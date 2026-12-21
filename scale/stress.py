"""A million synthetic rows in mixed order plus insertions, deletions and duplicates."""
from robust import audit
import json

N=1_000_000

def src(i):
    return str(1_000_000+i)+'|'+str(2_000_000+i)

def old():
    for i in range(N):
        yield str(i),src(i)
    for i in range(77, N, 1000):
        yield str(i),'conflicting old key'
    yield '','unknown'

def new():
    for j in range(N):
        i=(47_431*j+237)%N
        if i%100==99:
            continue
        val=src(i).replace('|','')[:-1]
        if i%20==0:
            val=str(int(val)+43)
        yield str(i),val
    for i in range(N,N+10_000):
        yield str(i),'only new'
    for i in range(56,N,1000):
        yield str(i),'conflicting new key'
    yield '','unknown'

if __name__=='__main__':
    report=audit(old(),new())
    print(json.dumps(report,indent=2))
    assert report['counts']['joined']==988_000
    assert report['counts']['exception']+report['counts']['training_errors']==50_000
    assert report['counts']['disputed']==0
    assert report['status']=='candidate for review'
