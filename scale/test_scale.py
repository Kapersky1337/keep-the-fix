import random
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from robust import audit, columns, vote
from minority import run
from stress import src


def pairs(n=512):
    v=[(str(i),src(i)) for i in range(n)]
    return v,[(k,x.replace('|','')[:-1]) for k,x in v]


class Review(unittest.TestCase):
    def test_order_and_duplicate(self):
        a,b=pairs()
        expected=audit(a,b)
        rng=random.Random(32)
        rng.shuffle(a)
        rng.shuffle(b)
        self.assertEqual(audit(a,b),expected)
        r=audit(a+[('20','other'),('','x'),('new','v')],b+[('30','other'),('','y')])
        self.assertEqual(r['counts']['joined'],510)
        self.assertEqual(r['counts']['a']['unmatched_unique'],1)
        self.assertEqual(r['counts']['a']['blank_keys'],1)
        self.assertEqual(r['counts']['b']['repeated_keys'],1)

    def test_ambiguity(self):
        a,b=pairs()
        r=audit(a,b)
        self.assertEqual(len(r['rules']),4)
        self.assertEqual(len(r['probe']['results']),4)
        self.assertEqual(r['counts']['tested_rows'],384)

    def test_conflict_never_teaches(self):
        a,b=pairs()
        r=audit(a+[('again',a[2][1])],b+[('again','wrong')])
        self.assertEqual(r['counts']['source_conflicts'],1)
        self.assertEqual(r['counts']['exception'],1)
        self.assertEqual(r['counts']['tested_rows'],385)

    def test_ambiguous_and_empty(self):
        self.assertEqual(audit([],[])['status'],'unresolved')
        self.assertEqual(audit(*pairs(128))['status'],'unresolved')
        self.assertEqual(vote([]),([],0))
        self.assertEqual(vote([('654','654'),('34','34')]),([()],0))

    def test_minor_branch(self):
        r=run()
        self.assertEqual(r['with_groups']['groups']['branch']['exception'],994)

    def test_small_group_and_many_groups(self):
        a,b=pairs()
        result=audit(a,b,group=lambda k,x:int(k)//15)
        self.assertEqual(result['status'],'unresolved')
        with self.assertRaises(ValueError):
            audit(a,b,group=lambda k,x:k)

    def test_no_majority(self):
        a,b=pairs()
        b=[(k,'not an ID' if i%2 else y) for i,(k,y) in enumerate(b)]
        self.assertEqual(audit(a,b)['status'],'unresolved')

    def test_bad_input(self):
        with TemporaryDirectory() as d:
            p=Path(d)/'test.csv'
            for bad in ('k,k\n1,2\n','k,v\n1,2,3\n',''):
                p.write_text(bad)
                with self.assertRaises(ValueError):
                    list(columns(p,'k','v'))

if __name__=='__main__':
    unittest.main()
