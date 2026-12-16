import json
import subprocess
import unittest
from collections import Counter
from unittest.mock import patch

import make_gold
import run
import score


class TestEval(unittest.TestCase):
    def test_dataset_contract(self):
        cases = json.loads(score.GOLD.read_text())
        self.assertEqual(cases, make_gold.CASES)
        self.assertEqual(len(set(c["id"] for c in cases)), 100)
        self.assertEqual(
            Counter(c["group"] for c in cases),
            {
                k: 20
                for k in ("refine", "discover", "ambiguous", "schedule", "personal")
            },
        )
        self.assertEqual(sum(len(c["turns"]) for c in cases), 380)
        self.assertEqual(
            len({json.dumps({k: v for k, v in c.items() if k != "id"}) for c in cases}),
            100,
        )

    def test_profile_safety(self):
        data = json.loads(
            subprocess.check_output(["node", str(score.ROOT / "fixtures.mjs")])
        )
        self.assertEqual(len(data), 20)
        for c in make_gold.CASES:
            if c["group"] != "personal":
                continue
            plan = data[c["id"]]["sets"]["1,2,3"]
            self.assertEqual(plan["codes"], c["turns"][1]["state"]["codes"])
            self.assertNotEqual(plan["confirmable"], c["incomplete"])

    def test_no_label_or_record_in_payload(self):
        session = dict(
            stage="list",
            limits={},
            choices=[dict(number=1, days=["Thu"])],
            selected=[1],
            profile=["passed"],
        )
        with patch(
            "run.call", return_value={"action": "select", "indices": [1]}
        ) as call:
            run.planner_turn("เอาข้อนี้", session, {})
            self.assertEqual(
                set(call.call_args.args[1]),
                {"stage", "message", "limits", "language", "choices", "selected"},
            )

    def test_strict_joint_state(self):
        self.assertEqual(
            score.compare(
                {"topic": "ญี่ปุ่น|ภาษาญี่ปุ่น", "days": ["Tue"]},
                {"topic": "ภาษาญี่ปุ่น", "days": ["Wed"]},
                True,
            ),
            ["days"],
        )
        self.assertEqual(
            score.compare(
                {"selected": [2, 3]}, {"selected": [3, 2], "avoid": ["Tue"]}, False
            ),
            ["avoid"],
        )
        t = {"intent": "select", "q": "สอง", "state": {"selected": [2]}}
        self.assertFalse(score.check_turn({}, t, {"action": "unavailable"})["jga"])
        self.assertIsNone(
            score.check_turn({}, dict(t, intent="ask", state={}), {"action": "ask"})[
                "jga"
            ]
        )

    def test_macro_equal_class_weight(self):
        macro, classes = score.macro(
            [("a", "a"), ("a", "b"), ("b", "b"), ("b", "unavailable")]
        )
        self.assertEqual(classes["b"]["f1"], 0.5)
        self.assertAlmostEqual(macro, (2 / 3 + 0.5) / 2)

    def test_rater_provenance(self):
        row = {"message": "ตอบ"}
        d = [dict(id="x", turns=[row])]
        review = dict(
            id="x", turn=1, reviewer="r", naturalness=5, sha256=score.sha("ตอบ")
        )
        with self.assertRaises(ValueError):
            score.apply_reviews(d, [dict(review, sha256="stale")])
        with self.assertRaises(ValueError):
            score.apply_reviews(d, [review, review])

    def test_missing_reviews_not_zero(self):
        r = score.check_turn(
            {}, dict(q="?", intent="ask", state={}), dict(action="ask", message="อะไร")
        )
        summary = score.summarize([dict(turns=[r], success=True)])
        self.assertIsNone(summary["human"])
        self.assertEqual(summary["claims"], 0)
        self.assertEqual(summary["state_n"], 0)
