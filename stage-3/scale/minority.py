"""A five-percent branch keeps both IDs intact. Should a global rule still be trusted?"""
import json
from robust import audit
from stress import src

N = 20_000

def inputs():
    for i in range(N):
        yield str(i), src(i)

def outputs():
    for i in range(N-1,-1,-1):
        x = src(i)
        yield str(i), x if i%20==0 else x.replace('|','')[:-1]

def department(k,x):
    return 'branch' if int(k)%20==0 else 'main'

def run():
    ordinary = audit(inputs(),outputs())
    cautious = audit(inputs(),outputs(),group=department)
    assert ordinary['status']=='candidate for review'
    assert cautious['status']=='unresolved'
    assert ordinary['counts']==cautious['counts']
    assert cautious['groups']['branch']['agrees']==0
    assert cautious['groups']['main']['agrees']==cautious['counts']['agrees']
    return dict(ordinary=ordinary['status'],with_groups=cautious)

if __name__=='__main__':
    print(json.dumps(run(),indent=2))
