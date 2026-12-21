"""Learn a short string program from a few aligned examples.

All operations are fixed before the examples are read. The machine can explain a
many-to-one change, but only a human can decide whether to accept it.
"""
from itertools import product
from collections import defaultdict

OPS = {
    'trim': str.strip,
    'lower': str.lower,
    'upper': str.upper,
    'drop-leading-zeros': lambda x: x.lstrip('0'),
    'keep-digits': lambda x: ''.join(c for c in x if c.isdecimal()),
    'remove-whitespace': lambda x: ''.join(x.split()),
}
for n in (1,2,3):
    OPS[f'drop-left-{n}']=lambda x,n=n: x[n:]
    OPS[f'drop-right-{n}']=lambda x,n=n: x[:-n]
for sep in ('|',',',';',':','-','/','.', '_',' '):
    OPS[f'delete-{sep!r}']=lambda x,sep=sep:x.replace(sep,'')
    OPS[f'first-{sep!r}']=lambda x,sep=sep:x.split(sep)[0]
    OPS[f'last-{sep!r}']=lambda x,sep=sep:x.split(sep)[-1]

def apply(text,program):
    for step in program:
        text=OPS[step](text)
    return text

def learn(pairs):
    """Enumerate minimum-length programs. Keep all ties and distinguish them later."""
    if not pairs:
        return []
    for depth in range(3):
        matches=[p for p in product(OPS,repeat=depth) if all(apply(s,p)==t for s,t in pairs)]
        if matches:
            return matches
    return []

def challenge(programs):
    """If candidate programs disagree on an unseen input, ask the user for that example."""
    if len(programs)<2:
        return None
    probes=('A09|5','9|01','02 4','1||3','3|','|3','9-7','1.0','A3b','A3|','204','7/12','0X3')
    best=None
    for value in probes:
        by_out=defaultdict(list)
        for p in programs:
            by_out[apply(value,p)].append(list(p))
        if len(by_out)>1 and (best is None or len(by_out)>len(best['results'])):
            best=dict(input=value,results=dict(by_out))
    return best
