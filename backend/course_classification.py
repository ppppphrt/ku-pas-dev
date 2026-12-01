"""Program classifications verified against published KU curriculum documents."""

# Match the full catalog code. These roles apply only to the named curriculum.
SKE_2565_COURSES = {
    "01219222-65": "required",
    "01219325-65": "elective",
    "01219346-65": "required",
    "01219497-65": "required",
    "01219499-65": "required",
}
SKE_2565_SOURCE = "https://cpe.ku.ac.th/wp-content/uploads/2023/09/ske_summary_short.pdf"


def program_classification(code):
    category = SKE_2565_COURSES.get(code)
    if category is None:
        return None
    return {
        "program": "SKE",
        "academic_year": 2565,
        "category": category,
        "source_url": SKE_2565_SOURCE,
    }
