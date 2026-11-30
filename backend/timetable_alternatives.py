"""Find section switches for GE courses that conflict with the planner."""

from catalog import overlap


def overlaps_any(section, slots):
    return any(overlap(slot, other) for slot in section["time_slots"] for other in slots)


def section_available(section, offering, program):
    return (
        section["campus"] == "บางเขน"
        and section["schedule_complete"]
        and bool(section["time_slots"])
        and not (
            offering and (
                offering["offered"] is False
                or offering["remaining"] == 0
                or (program and offering["programs"] and program not in offering["programs"])
            )
        )
    )


def suggest_switches(candidates, saved, locked, registered_codes, ge, program, max_credits):
    if not saved:
        return []
    credits = sum(item["course"]["credits"] for item in saved)
    registered = {code.split("-")[0] for code in registered_codes}
    codes = registered | {item["course"]["subject_code"].split("-")[0] for item in saved}
    alternatives = []
    for _, course, sections in sorted(candidates, key=lambda row: -row[0])[:24]:
        if course["subject_code"].split("-")[0] in codes or credits + course["credits"] > max_credits:
            continue
        for target in sections:
            if overlaps_any(target, locked):
                continue
            clashes = [item for item in saved if overlaps_any(target, item["section"]["time_slots"])]
            if len(clashes) != 1:
                continue
            current = clashes[0]
            if current["course"]["subject_code"].split("-")[0] in registered:
                continue
            fixed = [*locked, *target["time_slots"]]
            fixed.extend(
                slot for item in saved if item is not current
                for slot in item["section"]["time_slots"]
            )
            code = current["course"]["subject_code"]
            replacement = next((
                section for section in current["course"]["sections"]
                if section["section_id"] != current["section"]["section_id"]
                and section_available(
                    section, ge.offerings.get((code, section["section_id"])), program
                )
                and not overlaps_any(section, fixed)
            ), None)
            if replacement:
                alternatives.append({
                    "course": course,
                    "section": target,
                    "change": {**current, "replacement": replacement},
                })
                break
        if len(alternatives) == 3:
            break
    return alternatives
