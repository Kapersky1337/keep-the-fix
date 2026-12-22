"""Count changes by column in two row-aligned CSV releases using a declared stable key."""
import argparse
import csv
import json
from pathlib import Path
from collections import Counter

def paired(old, new, key):
    with old.open(encoding='utf-8-sig',newline='') as first, new.open(encoding='utf-8-sig',newline='') as second:
        before,after=csv.reader(first,strict=True), csv.reader(second,strict=True)
        fields=next(before)
        if fields!=next(after) or len(fields)!=len(set(fields)):
            raise ValueError("Require identical, unique field names")
        index=fields.index(key)
        yield fields
        seen=set()
        for i,(x,y) in enumerate(zip(before,after,strict=True),1):
            if len(x)!=len(fields) or len(y)!=len(fields):
                raise ValueError(f"Wrong column count at data row {i}")
            row=x[index]
            if not row or row!=y[index] or row in seen:
                raise ValueError(f"Expected unique aligned keys at data row {i}")
            seen.add(row)
            yield row,x,y

def census(old, new, key):
    rows=paired(old,new,key)
    fields=next(rows)
    n=0
    counts=Counter()
    examples={}
    for row,x,y in rows:
        n+=1
        for i,(a,b) in enumerate(zip(x,y)):
            if a!=b:
                counts[fields[i]]+=1
                if fields[i] not in examples:
                    examples[fields[i]]=dict(row=row,before=a[:90],after=b[:90])
    return dict(rows=n,columns=len(fields),changes=dict(counts.most_common()),examples=examples)

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('old',type=Path)
    p.add_argument('new',type=Path)
    p.add_argument('--key',required=True)
    args=p.parse_args()
    print(json.dumps(census(args.old,args.new,args.key),indent=2))
