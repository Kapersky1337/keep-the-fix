"""Analyze two aligned releases without uploading rows or modifying either input."""
from census import paired
from collections import Counter
import argparse
from pathlib import Path
import json
import time
from symbolic import learn,challenge,apply

def analyze(old,new,key,field,n=32,profile=(),pause=0):
    stream=paired(old,new,key)
    columns=next(stream)
    index=columns.index(field)
    pairs=[(columns.index(anchor),columns.index(dependent)) for anchor,dependent in profile]
    stats={name:Counter() for _,name in profile}
    changes=Counter()
    seen_train={}
    provisional=[]
    held=Counter()
    mismatches=Counter()
    seen_input=set()
    output_parent={}
    collisions=set()
    held_counterexample={}
    N=0
    for row,x,y in stream:
        N+=1
        if pause and N%1000==0:
            time.sleep(pause)
        for i,(a,b) in enumerate(zip(x,y)):
            if a!=b:
                changes[columns[i]]+=1
        for i,j in pairs:
            if not x[i] or x[i]!=y[i]:
                continue
            count=stats[columns[j]]
            count["compared"]+=1
            size=x[i].count('|')+1
            old_len=x[j].count('|')+1
            new_len=y[j].count('|')+1
            if old_len!=size:
                count['before_mismatch']+=1
            if new_len!=size:
                count['after_mismatch']+=1
            if old_len!=size and new_len==size:
                count['new_arity_aligned']+=1
                if [v.strip() for v in x[j].split('|') if v.strip()]==[v.strip() for v in y[j].split('|') if v.strip()]:
                    count['aligned_nonblank_sequence_unchanged']+=1
        source=x[index]
        result=y[index]
        if not source:
            held['empty_source']+=1
            if result:
                held['filled_source']+=1
            continue
        if result not in output_parent:
            output_parent[result]=(source,row)
        elif source!=output_parent[result][0]:
            collisions.add(result)
        seen_input.add(source)
        if len(seen_train)<n:
            if source in seen_train and seen_train[source][0]!=result:
                raise ValueError("No deterministic hypothesis fits the examples")
            seen_train[source]=(result,row)
            if len(seen_train)==n:
                provisional=learn([(k,v[0]) for k,v in seen_train.items()])
        elif source not in seen_train:
            held['test_rows']+=1
            if source!=result:
                held['changed_test_rows']+=1
            for rule in provisional:
                if apply(source,rule)!=result:
                    mismatches[rule]+=1
                    held_counterexample.setdefault(rule,row)
        elif result!=seen_train[source][0]:
            held['conflicting_repeats']+=1
    return dict(rows=N,columns=len(columns),changes=dict(changes.most_common()),
                examples=len(seen_train),distinct_inputs=len(seen_input),
                distinct_test_inputs=len(seen_input)-len(seen_train),distinct_outputs=len(output_parent),
                outputs_with_multiple_inputs=len(collisions),counts=dict(held),
                programs=[dict(rule=list(p),test_errors=mismatches[p],first_failing_row=held_counterexample.get(p)) for p in provisional],
                discriminating_probe=challenge(provisional),column_groups={k:dict(v) for k,v in stats.items()})

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('old',type=Path)
    p.add_argument('new',type=Path)
    p.add_argument('--key',required=True)
    p.add_argument('--field',required=True)
    p.add_argument('--pair',action='append',nargs=2,default=[])
    p.add_argument('--pause',type=float,default=0)
    p.add_argument('--examples',type=int,default=32)
    args=p.parse_args()
    if args.examples<1 or args.pause<0:
        p.error('Require positive example count and nonnegative pause')
    print(json.dumps(analyze(args.old,args.new,args.key,args.field,args.examples,args.pair,args.pause),indent=2))
