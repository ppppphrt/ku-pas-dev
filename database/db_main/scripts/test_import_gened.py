import unittest
from import_gened import validate
from unittest.mock import patch

class GeneralEducationTests(unittest.TestCase):
    def row(self, code="01001317-67", weights="15,85"):
        header={i:s for i,s in enumerate(("csubject_id","subject_code","subject_name_th","subject_name_en","start_year","teacher_code","competency_ids","comp_weights","gelo_ids"))}
        course=dict(enumerate(["1001",code,"รายวิชาทดสอบ","Example", "2567","32543030","1,2",weights,"1,2"]))
        return [(1,header),(2,course)]
    def test_valid_record(self):
        with patch("import_gened.rows",return_value=iter(self.row())):
            actual=validate(b"fixture")
        self.assertEqual(actual[0][-2],"valid")
    def test_zero_weights_are_flagged_not_fabricated(self):
        with patch("import_gened.rows",return_value=iter(self.row(weights="0,0"))):
            actual=validate(b"fixture")
        self.assertEqual(actual[0][-2],"review_required")
    def test_repeated_codes_rejected(self):
        cells=self.row()
        cells.append((3,{**cells[1][1],0:"1002"}))
        with patch("import_gened.rows",return_value=iter(cells)):
            with self.assertRaisesRegex(ValueError,"duplicate"):validate(b"fixture")

if __name__=="__main__":unittest.main()
