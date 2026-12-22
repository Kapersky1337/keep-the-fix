from collections import Counter
import io
import json
from pathlib import Path
import unittest

import replay


class MemoryCSV:
    def __init__(self, *records):
        self.records = records

    def open(self, **kwargs):
        return io.StringIO(",".join(replay.FIELDS)+"\n"+"\n".join(self.records)+"\n")


class AuditTests(unittest.TestCase):
    def test_five_objects(self):
        root = Path(__file__).parent
        actual = replay.replay(root/"example-2021.csv", root/"example-2026.csv")
        actual = json.loads(json.dumps(actual))
        self.assertEqual(actual, json.loads((root/"example.json").read_text()))
        wiki = actual["Wikidata"]
        witness = wiki["shortest_assessable_reorder"]
        self.assertEqual(witness["object_id"], 5814)
        self.assertEqual(witness["tags"], ["Animals","Boars","Deer","Dogs"])
        self.assertEqual(witness["single_tag_prediction"], witness["later"])
        self.assertNotEqual(witness["earlier"], witness["later"])
        self.assertEqual(Counter(witness["earlier"]), Counter(witness["later"]))

    def test_reject_duplicate_key_and_malformed_input(self):
        for f in [MemoryCSV("1,A,Y,X","01,A,Y,X"), MemoryCSV(",A,Y,X"), MemoryCSV("2,A")]:
            with self.assertRaises(ValueError):
                list(replay.project(f))

    def test_conflicts_blanks_and_missing(self):
        mapping = {"A":{"a":[1]}, "B":{"b":[2],"c":[3]}, "C":{" ":[4]}}
        for tag in ("B","C","D"):
            prediction, error = replay.anchors_for(["A",tag], mapping)
            self.assertIsNone(prediction)
            self.assertTrue(error)

    def test_sort_preserves_counts_and_blanks(self):
        self.assertEqual(replay.relation(["a","a","b"],["b","a","b"]), "different_contents")
        self.assertEqual(replay.relation(["a","","b"],["b","a",""]), "reordered")
        self.assertEqual(replay.relation(["a","b"],["a","b"]), "same_sequence")

    def test_decision_can_move_either_way_or_stay_unresolved(self):
        old = MemoryCSV("1,A,a,m","2,B,b,n","3,A|B,a|b,m|n","4,A|B,b|a,m|n",
                        "5,A|B,z|y,m|n","6,A|X,a|x,m|t","7,A|B,a|b,m|n")
        new = MemoryCSV("6,A|X,x|a,t|m","3,A|B,b|a,m|n","5,A|B,y|z,m|n",
                        "4,A|B,a|b,m|n","7,B|A,b|a,n|m")
        report = replay.replay(old,new)
        self.assertEqual(report["scope"]["changed_tag_text"],1)
        self.assertEqual(report["Wikidata"]["reordered"],4)
        self.assertEqual(report["Wikidata"]["reordered_assessable"],3)
        self.assertEqual(report["Wikidata"]["agreement_among_reorders"],
                         {"toward":1,"away":1,"neither":1})


if __name__ == "__main__":
    unittest.main()
