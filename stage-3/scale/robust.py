"""Match two exports on disk, then test *all* best short rules on unseen inputs."""
from collections import Counter
from contextlib import closing
from hashlib import blake2b
from itertools import product
from pathlib import Path
from tempfile import TemporaryDirectory
import csv
import json
import sqlite3
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from symbolic import OPS, apply, challenge


def columns(path, key, field):
    with open(path, encoding='utf-8-sig', newline='') as fh:
        data = csv.reader(fh, strict=True)
        names = next(data, None)
        if not names or len(names) != len(set(names)) or key == field:
            raise ValueError('Require unique headers and two different fields')
        i, j = names.index(key), names.index(field)
        for line, row in enumerate(data, 2):
            if len(row) != len(names):
                raise ValueError(f'Wrong field count at record {line}')
            yield row[i], row[j]


def vote(pairs):
    """Lexicographic rule score = fewest disagreements, then fewest operations."""
    if not pairs:
        return [], 0
    best = (len(pairs)+1, 3)
    tied = []
    for depth in range(3):
        for rule in product(OPS, repeat=depth):
            errors = 0
            for x,y in pairs:
                if apply(x, rule) != y:
                    errors += 1
                if errors > best[0]:
                    break
            score = (errors, depth)
            if score < best:
                best = score
                tied = [rule]
            elif score == best:
                tied.append(rule)
        if not best[0]:
            break
    return tied, best[0]


def fingerprint(value):
    return blake2b(value.encode('utf8'), digest_size=12, person=b'keep-fix-v1').digest()


def run(db, before, after, sample=128, group=None):
    """Read each iterable exactly once. All temporary tables live in a disposable file."""
    if not 16 <= sample <= 4096:
        raise ValueError('Choose 16 to 4096 distinct training sources')
    db.executescript('PRAGMA temp_store=FILE; PRAGMA journal_mode=OFF; PRAGMA cache_size=-8192;')
    counts = {}
    for name, entries in (('a',before), ('b',after)):
        db.execute(f'CREATE TABLE {name}(id TEXT PRIMARY KEY,v TEXT,n INTEGER) WITHOUT ROWID')
        db.executemany(f'INSERT INTO {name} VALUES (?,?,1) ON CONFLICT(id) DO UPDATE SET n=n+1',entries)
        counts[name] = dict(zip(('rows','keys','repeated_keys'), db.execute(
            f"SELECT coalesce(sum(n),0),count(*),count(*) FILTER(WHERE n>1) FROM {name}").fetchone()))
    db.create_function('blank',1,lambda k: int(not k.strip()))
    for name,other in [('a','b'),('b','a')]:
        counts[name]['blank_keys'] = db.execute(f'SELECT coalesce(sum(n),0) FROM {name} WHERE blank(id)').fetchone()[0]
        counts[name]['unmatched_unique'] = db.execute(
            f'SELECT count(*) FROM {name} t WHERE t.n=1 AND NOT blank(t.id) AND NOT EXISTS(SELECT 1 FROM {other} s WHERE t.id=s.id)').fetchone()[0]
    db.execute("""CREATE TABLE pair AS SELECT a.id id,a.v x,b.v y FROM a JOIN b USING(id)
                  WHERE a.n=1 AND b.n=1 AND NOT blank(a.id)""")
    counts['joined'] = db.execute("SELECT count(*) FROM pair").fetchone()[0]
    counts['empty_source'] = db.execute("SELECT count(*) FROM pair WHERE x=''").fetchone()[0]
    db.execute("CREATE INDEX xy ON pair(x,y)")
    db.execute("CREATE TABLE src AS SELECT x,min(y) y,count(*) n,min(y)!=max(y) conflict FROM pair WHERE x!='' GROUP BY x")
    counts['sources'], counts['source_conflicts'] = db.execute(
        'SELECT count(*),coalesce(sum(conflict),0) FROM src').fetchone()
    counts['outputs_with_multiple_inputs'] = db.execute(
        "SELECT count(*) FROM (SELECT y FROM pair WHERE x!='' GROUP BY y HAVING min(x)!=max(x))").fetchone()[0]
    db.create_function('rank_key', 1, fingerprint)
    training = list(db.execute('SELECT x,y FROM src WHERE NOT conflict ORDER BY rank_key(x),x LIMIT ?', (sample,)))
    counts['training_sources'] = len(training)
    training_keys = {x for x,_ in training}
    result = dict(counts=counts, status='unresolved', rules=[])
    if len(training) != sample:
        result['reason'] = 'too few unambiguous examples'
        return result
    programs, errors = vote(training)
    counts['training_errors'] = errors
    result['rules'] = programs
    result['probe'] = challenge(programs)
    if errors*5 > sample or len(programs)>32:
        result['reason'] = 'weak training agreement or too many ties'
        return result
    held = Counter()
    examples = []
    per_group = {}
    for k,x,y in db.execute("SELECT id,x,y FROM pair WHERE x!='' ORDER BY id"):
        if x in training_keys:
            held['training_rows'] += 1
            continue
        predicted = {apply(x,p) for p in programs}
        case = 'disputed' if len(predicted)>1 else 'agrees' if y in predicted else 'exception'
        held[case] += 1
        if group:
            g = group(k,x)
            if g not in per_group and len(per_group) >= 256:
                raise ValueError('Choose up to 256 groups')
            per_group.setdefault(g,Counter())[case] += 1
        if case!='agrees' and len(examples)<8:
            examples.append((k,case))
    counts.update({k:held[k] for k in ('training_rows','disputed','agrees','exception')})
    tested = held['disputed']+held['agrees']+held['exception']
    counts['tested_rows'] = tested
    result['review_examples'] = examples
    if counts['sources']-sample<sample or 5*held['agrees']<4*tested:
        result['reason'] = 'insufficient coverage or weak held-out agreement'
    else:
        result['status'] = 'candidate for review'
    if group:
        result['groups'] = per_group
        # A small group is left unresolved too. Only observed test groups are checked.
        for tally in per_group.values():
            if tally.total()<16 or 5*tally['agrees']<4*tally.total():
                result.update(status='unresolved', reason='a review group lacks support')
                break
    assert counts['empty_source']+held['training_rows']+tested==counts['joined']
    return result


def audit(before,after,sample=128,group=None):
    with TemporaryDirectory() as d, closing(sqlite3.connect(Path(d)/'work.db')) as db:
        return run(db,before,after,sample,group)


if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('old')
    parser.add_argument('new')
    parser.add_argument('--key',required=True)
    parser.add_argument('--field',required=True)
    options=parser.parse_args()
    print(json.dumps(audit(*(columns(path,options.key,options.field) for path in (options.old,options.new))),indent=2))
