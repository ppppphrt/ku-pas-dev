"""Export only the code and bilingual course names for KU-PAS chat lookup."""
import csv
from pathlib import Path

from import_gened import csv_source_rows, validate

if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    raw = (root / "data/gened_master_import.csv").read_bytes()
    records = validate(raw, csv_source_rows(raw))
    destination = root.parents[1] / "backend/data/ge_master_names.csv"
    with destination.open("w", encoding="utf-8", newline="") as output:
        writer = csv.writer(output, lineterminator="\n")
        writer.writerow(["subject_code", "subject_name_th", "subject_name_en"])
        for record in records:
            writer.writerow(record[2:5])
