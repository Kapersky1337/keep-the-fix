import csv
from pathlib import Path
import tempfile
import unittest
from audit import analyze
from symbolic import learn,challenge,apply

class AuditTests(unittest.TestCase):
    def run_pairs(self, pairs, n=3):
        with tempfile.TemporaryDirectory() as root:
            paths=[Path(root)/t for t in ("a.csv","b.csv")]
            for j,path in enumerate(paths):
                with path.open("w",newline="") as out:
                    writer=csv.writer(out)
                    writer.writerow(["record","code"])
                    for i,pair in enumerate(pairs):
                        writer.writerow([str(i),pair[j]])
            return analyze(*paths,"record","code",n)

    def test_truncation_unknown(self):
        sample=[("111","11"),("139","13"),("994","99")]
        self.assertEqual(learn(sample),[("drop-right-1",)])

    def test_distinguishing_example(self):
        sample=[("1083|162539","108316253"),("9|124","912"),("005","00")]
        candidates=learn(sample)
        self.assertIn(("delete-'|'","drop-right-1"),candidates)
        witness=challenge(candidates)
        self.assertTrue(witness)
        self.assertGreater(len(witness["results"]),1)
        for output,programs in witness["results"].items():
            for program in programs:
                self.assertEqual(output,apply(witness['input'],program))

    def test_unknown_or_conflicting(self):
        self.assertEqual(learn([("8","x"),("7","y")]),[])
        with self.assertRaises(ValueError):
            self.run_pairs([("13","1"),("13","3"),("009","9")])

    def test_grouped_holdout(self):
        r=self.run_pairs([("000",""),("034","34"),("035","35"),("034","34"),("05","5"),("05","5"),("05","500")])
        self.assertEqual(r['distinct_test_inputs'],1)
        self.assertEqual(r['counts']['test_rows'],3)
        self.assertEqual(r['programs'][0]['test_errors'],1)
        self.assertEqual(r['programs'][0]['first_failing_row'],"6")

    def test_collision_not_equality(self):
        r=self.run_pairs([("110","11"),("111","11"),("150","15"),("151","15"),("151","15"),("160","16")])
        self.assertEqual(r['outputs_with_multiple_inputs'],2)
        self.assertEqual(r['distinct_inputs'],5)
        self.assertEqual(r['distinct_outputs'],3)

    def test_no_change(self):
        r=self.run_pairs([("A","A"),("B","B"),("C","C"),("D","D")])
        self.assertEqual(r['programs'],[dict(rule=[],test_errors=0,first_failing_row=None)])
        self.assertEqual(r['changes'],{})

    def test_empty_data(self):
        r=self.run_pairs([("",""),("","a")])
        self.assertFalse(r['programs'])
        self.assertEqual(r['counts']['filled_source'],1)

    def test_one_batch_clean_but_future_breaks(self):
        r=self.run_pairs([("10","10"),("11","11"),("12","12"),("13","1")])
        self.assertEqual(r['programs'],[dict(rule=[],test_errors=1,first_failing_row="3")])

    def test_parallel_change_can_go_in_opposite_directions(self):
        with tempfile.TemporaryDirectory() as root:
            old,new=Path(root)/"a.csv",Path(root)/"b.csv"
            old.write_text("k,names,ids,place\n462,Tiffany Studios|Louis Comfort Tiffany,162541|162542,American\n")
            new.write_text("k,names,ids,place\n462,Tiffany Studios|Louis Comfort Tiffany,16254116254, |American\n")
            stats=analyze(old,new,"k","ids",32,[("names","ids"),("names","place")])
            self.assertEqual(stats["column_groups"]["ids"]["after_mismatch"],1)
            self.assertEqual(stats["column_groups"]["place"]["new_arity_aligned"],1)
            self.assertEqual(stats["column_groups"]["place"]["aligned_nonblank_sequence_unchanged"],1)
            self.assertEqual(stats["programs"],[])

    def test_wrong_order(self):
        with tempfile.TemporaryDirectory() as root:
            old,new=Path(root)/"a.csv",Path(root)/"b.csv"
            old.write_text("k,v\n1,A\n2,B\n")
            new.write_text("k,v\n2,B\n1,A\n")
            with self.assertRaises(ValueError):
                analyze(old,new,"k","v",2)

if __name__=='__main__':
    unittest.main()
