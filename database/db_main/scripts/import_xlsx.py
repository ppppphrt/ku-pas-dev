import argparse
import csv
import hashlib
import io
import os
import pathlib
import re
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from urllib.parse import urlsplit

N = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
SPEC = {
    "subjects.xlsx": (
        "catalog.subjects_raw",
        [
            "subject_code",
            "subject_name_th",
            "subject_name_en",
            "campus_name_th",
            "faculty_name_th",
            "edulevel_name_th",
            "credit",
            "subject_type",
            "subject_desc_th",
            "subject_desc_en",
        ],
    ),
    "sections.xlsx": (
        "catalog.sections_raw",
        [
            "section_id",
            "subject_code",
            "section_code",
            "campus_name_th",
            "faculty_name_th",
            "edulevel_name_th",
            "total_seat",
            "total_registered",
        ],
    ),
    "schedules.xlsx": (
        "catalog.schedules_raw",
        [
            "section_id",
            "time_from",
            "time_to",
            "mon",
            "tue",
            "wed",
            "thu",
            "fri",
            "sat",
            "sun",
        ],
    ),
    "enrollments.xlsx": ("restricted.enrollments_raw", ["student_code", "section_id"]),
}


def rows(raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        ss = []
        if "xl/sharedStrings.xml" in z.namelist():
            for _, e in ET.iterparse(z.open("xl/sharedStrings.xml"), events=("end",)):
                if e.tag == N + "si":
                    ss.append("".join(t.text or "" for t in e.iter(N + "t")))
                    e.clear()
        sheet = next(
            n for n in z.namelist() if re.fullmatch(r"xl/worksheets/sheet[0-9]+.xml", n)
        )
        for _, e in ET.iterparse(z.open(sheet), events=("end",)):
            if e.tag != N + "row":
                continue
            row = {}
            for c in e.findall(N + "c"):
                letters = re.match("[A-Z]+", c.get("r", ""))
                if not letters:
                    continue
                ix = 0
                for char in letters.group():
                    ix = ix * 26 + ord(char) - 64
                v = c.find(N + "v")
                inline = c.find(N + "is")
                value = (
                    v.text
                    if v is not None
                    else "".join(x.text or "" for x in inline.iter(N + "t"))
                    if inline is not None
                    else ""
                )
                if c.get("t") == "s" and value is not None:
                    value = ss[int(value)]
                row[ix - 1] = value or ""
            yield int(e.get("r", "0")), row
            e.clear()


def run(sql):
    return subprocess.run(
        ["psql", "-X", "-v", "ON_ERROR_STOP=1", "-A", "-t", "-q"],
        input=sql,
        text=True,
        check=True,
        capture_output=True,
    ).stdout.strip()


def official_source(value):
    url = urlsplit(value)
    host = url.hostname or ""
    if (
        url.scheme != "https"
        or not (host in {"ku.ac.th", "my.ku.th"} or host.endswith(".ku.ac.th"))
        or url.username
        or url.password
        or url.fragment
        or url.query
        or any(char.isspace() or char == "\\" for char in value)
    ):
        raise argparse.ArgumentTypeError(
            "Use the official KU HTTPS source URL without a query or fragment"
        )
    return value


def academic_term(value):
    match = re.fullmatch(r"(\d{4})/([123])", value)
    if not match or not 2500 <= int(match[1]) <= 2700:
        raise argparse.ArgumentTypeError(
            "Use the Buddhist Era year and term as YYYY/1, YYYY/2 or YYYY/3"
        )
    return value


def prepare_workbooks(archive, directory, spec, sha):
    if len(archive.namelist()) != len(spec) or set(archive.namelist()) != set(spec):
        raise ValueError("ZIP must contain exactly " + ", ".join(spec))

    copies, counts = [], {}
    for name, (table, headers) in spec.items():
        destination = pathlib.Path(directory) / (name + ".csv")
        number = 0
        with destination.open("w", encoding="utf-8", newline="") as output:
            writer = csv.writer(output)
            record_rows = iter(rows(archive.read(name)))
            first, header_cells = next(record_rows, (None, {}))
            if (
                first != 1
                or [header_cells.get(i, "") for i in range(len(headers))] != headers
            ):
                raise ValueError("Unexpected headers in " + name)
            for source_row, cells in record_rows:
                values = [cells.get(i, "") for i in range(len(headers))]
                writer.writerow([sha, source_row, *values])
                number += 1
        copies.append((table, headers, destination))
        counts[name] = number
    return copies, counts


def sql_text(value):
    return "'" + value.replace("'", "''") + "'" if value is not None else "NULL"


def main():
    parser = argparse.ArgumentParser(
        description="Validate or import a KU course-catalog export."
    )
    parser.add_argument(
        "--source",
        type=pathlib.Path,
        default=os.getenv("SOURCE_ZIP", "/input/source.zip"),
    )
    parser.add_argument(
        "--catalog-only",
        action="store_true",
        help="Accept only the three public catalog workbooks",
    )
    parser.add_argument(
        "--validate-only",
        action="store_true",
        help="Read and validate the archive without writing to PostgreSQL",
    )
    parser.add_argument(
        "--academic-term",
        type=academic_term,
        help="Buddhist Era academic year/term from the source owner",
    )
    parser.add_argument(
        "--source-url", type=official_source, help="Official KU catalog source URL"
    )
    args = parser.parse_args()
    if not args.source.is_file():
        parser.error("Place the source ZIP at data/source.zip or pass --source")
    if (
        args.catalog_only
        and not args.validate_only
        and not (args.academic_term and args.source_url)
    ):
        parser.error(
            "Catalog-only imports need a confirmed --academic-term and --source-url"
        )

    with args.source.open("rb") as input_file:
        sha = hashlib.file_digest(input_file, "sha256").hexdigest()
    if (
        not args.validate_only
        and run(f"SELECT count(*) FROM ingestion.batches WHERE sha256={sql_text(sha)}")
        == "1"
    ):
        print("Already imported", sha)
        return

    spec = (
        {name: item for name, item in SPEC.items() if name != "enrollments.xlsx"}
        if args.catalog_only
        else SPEC
    )
    with (
        zipfile.ZipFile(args.source) as archive,
        tempfile.TemporaryDirectory() as directory,
    ):
        copies, counts = prepare_workbooks(archive, directory, spec, sha)
        if args.catalog_only and not all(counts.values()):
            parser.error(
                "The public export must include subjects, sections and schedules"
            )
        if args.validate_only:
            print("VALIDATED", sha, counts)
            return

        # Keep the source row and ZIP checksum on every imported record.
        statements = [
            "BEGIN;",
            "SET LOCAL standard_conforming_strings = on;",
            (
                "INSERT INTO ingestion.batches (sha256, source_name, academic_term) VALUES "
                f"({sql_text(sha)}, {sql_text(args.source_url or 'source.zip')}, {sql_text(args.academic_term)});"
            ),
        ]
        for table, headers, destination in copies:
            columns = ",".join(["sha256", "source_row", *headers])
            statements.append(
                f"\\copy {table} ({columns}) FROM {sql_text(str(destination))} WITH (FORMAT csv, NULL '\\N');"
            )
        statements.append("COMMIT;")
        run("\n".join(statements) + "\n")
        print("IMPORTED", sha, counts)


if __name__ == "__main__":
    main()
