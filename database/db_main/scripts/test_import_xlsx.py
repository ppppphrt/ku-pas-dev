import io
import sys
import tempfile
import unittest
import zipfile
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch
from xml.etree import ElementTree as ET

import import_xlsx


def workbook(headers):
    output = io.BytesIO()
    sheet = ET.Element("worksheet", xmlns=import_xlsx.N[1:-1])
    sheet_data = ET.SubElement(sheet, "sheetData")
    for number, values in enumerate((headers, [f"fixture-{name}" for name in headers]), 1):
        row = ET.SubElement(sheet_data, "row", r=str(number))
        for column, value in enumerate(values):
            cell = ET.SubElement(row, "c", r=f"{chr(65 + column)}{number}", t="inlineStr")
            ET.SubElement(ET.SubElement(cell, "is"), "t").text = value
    with zipfile.ZipFile(output, "w") as archive:
        archive.writestr("xl/worksheets/sheet1.xml", ET.tostring(sheet))
    return output.getvalue()


class CatalogImportTests(unittest.TestCase):
    def fixture(self, directory, *, include_enrollment=False):
        path = Path(directory) / "source.zip"
        with zipfile.ZipFile(path, "w") as archive:
            for name, (_, headers) in import_xlsx.SPEC.items():
                if name != "enrollments.xlsx" or include_enrollment:
                    archive.writestr(name, workbook(headers))
        return path

    def test_validation_uses_only_public_workbooks_without_connecting(self):
        with tempfile.TemporaryDirectory() as temp:
            path = self.fixture(temp)
            command = ["import_xlsx.py", "--source", str(path), "--catalog-only", "--validate-only"]
            with (
                patch.object(sys, "argv", command),
                patch.object(import_xlsx, "run") as db,
                redirect_stdout(io.StringIO()) as report,
            ):
                import_xlsx.main()
        db.assert_not_called()
        self.assertIn("VALIDATED", report.getvalue())
        self.assertIn("'sections.xlsx': 1", report.getvalue())
        self.assertNotIn("enrollments", report.getvalue())

    def test_catalog_mode_rejects_a_zip_containing_enrollment(self):
        with tempfile.TemporaryDirectory() as temp:
            path = self.fixture(temp, include_enrollment=True)
            command = ["import_xlsx.py", "--source", str(path), "--catalog-only", "--validate-only"]
            with (
                patch.object(sys, "argv", command),
                patch.object(import_xlsx, "run") as db,
                self.assertRaisesRegex(ValueError, "exactly subjects.xlsx, sections.xlsx, schedules.xlsx"),
            ):
                import_xlsx.main()
        db.assert_not_called()

    def test_catalog_import_records_verified_source_period_and_public_tables(self):
        with tempfile.TemporaryDirectory() as temp:
            path = self.fixture(temp)
            command = [
                "import_xlsx.py", "--source", str(path), "--catalog-only",
                "--academic-term", "2569/2", "--source-url", "https://my.ku.th/",
            ]
            with patch.object(sys, "argv", command), patch.object(import_xlsx, "run", return_value="0") as db:
                import_xlsx.main()
        statement = db.call_args_list[-1].args[0]
        self.assertIn("'https://my.ku.th/', '2569/2'", statement)
        self.assertEqual(statement.count("\\copy catalog."), 3)
        self.assertNotIn("restricted.", statement)
        self.assertIn("COMMIT;", statement)
