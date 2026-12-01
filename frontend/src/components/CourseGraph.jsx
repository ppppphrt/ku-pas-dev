import { useEffect, useId, useRef, useState } from "react";

function measureEdges(graph) {
  const frame = graph.getBoundingClientRect();
  const horizontal =
    getComputedStyle(graph).getPropertyValue("--graph-layout").trim() ===
    "horizontal";
  const focus = graph
    .querySelector("[data-graph-focus]")
    .getBoundingClientRect();

  function position(node, side, fraction = 0.5) {
    return {
      x: (side === "right" ? node.right : node.left) - frame.left,
      y: node.top - frame.top + node.height * fraction,
    };
  }

  function edges(selector, incoming) {
    const nodes = [...graph.querySelectorAll(selector)];
    return nodes.map((element, index) => {
      const node = element.getBoundingClientRect();
      const port = (index + 1) / (nodes.length + 1);
      const from = incoming
        ? position(node, "right")
        : position(focus, "right", port);
      const to = incoming
        ? position(focus, "left", port)
        : position(node, "left");
      let path;
      if (horizontal) {
        const middle = (from.x + to.x) / 2;
        path = `M ${from.x} ${from.y} C ${middle} ${from.y}, ${middle} ${to.y}, ${to.x - 4} ${to.y}`;
      } else {
        const start = incoming
          ? position(node, "left")
          : position(focus, "left", port);
        const rail = 12 + (index % 4) * 5;
        path = `M ${start.x} ${start.y} H ${rail} V ${to.y} H ${to.x - 4}`;
      }
      return { path, kind: element.dataset.graphEdge };
    });
  }

  return [
    ...edges("[data-graph-from]", true),
    ...edges("[data-graph-to]", false),
  ];
}

export default function CourseGraph({
  course,
  incoming,
  outgoing,
  focusNote,
  select,
  l,
}) {
  const graphRef = useRef(null);
  const markerPrefix = useId();
  const [edges, setEdges] = useState([]);

  useEffect(() => {
    const graph = graphRef.current;
    let frame;
    function refresh() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setEdges(measureEdges(graph)));
    }
    refresh();
    const observer =
      typeof ResizeObserver === "function" ? new ResizeObserver(refresh) : null;
    observer?.observe(graph);
    graph
      .querySelectorAll(".degree-node")
      .forEach((node) => observer?.observe(node));
    window.addEventListener("resize", refresh);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", refresh);
    };
  }, [course.code]);

  function node(row) {
    const title = `${row.code} ${row.name}`;
    return (
      <>
        {row.linkable ? (
          <button
            type="button"
            className="degree-course-link"
            onClick={() => {
              select(row.code);
              requestAnimationFrame(() =>
                graphRef.current?.querySelector("[data-graph-focus]")?.focus(),
              );
            }}
          >
            {title}
          </button>
        ) : (
          <strong>{title}</strong>
        )}
        <p>{row.note}</p>
      </>
    );
  }

  return (
    <figure
      className="degree-graph-figure"
      aria-label={l("กราฟความสัมพันธ์รายวิชา", "Course relationship graph")}
    >
      <figcaption className="degree-graph-legend">
        <span>
          <i className="degree-legend-pre" aria-hidden="true" />
          {l("เส้นทึบ · วิชาบังคับก่อน", "Solid line · prerequisite")}
        </span>
        <span>
          <i className="degree-legend-co" aria-hidden="true" />
          {l("เส้นประ · เรียนควบได้", "Dashed line · corequisite")}
        </span>
        <span>
          {l(
            "ลูกศรชี้ไปยังวิชาที่ใช้เงื่อนไข",
            "Arrows point to the course with that requirement.",
          )}
        </span>
        <span>
          {l(
            "กดชื่อวิชาเพื่อดูผังของวิชานั้น",
            "Select a course to open its graph.",
          )}
        </span>
      </figcaption>
      <div className="degree-graph" ref={graphRef}>
        <svg
          className="degree-graph-edges"
          aria-hidden="true"
          focusable="false"
        >
          <defs>
            {["pre", "co", "other"].map((kind) => (
              <marker
                key={kind}
                id={`${markerPrefix}-${kind}`}
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto"
              >
                <path
                  className={`degree-arrow-${kind}`}
                  d="M 0 0 L 10 5 L 0 10 z"
                />
              </marker>
            ))}
          </defs>
          {edges.map(({ path, kind }, index) => (
            <path
              key={index}
              d={path}
              data-kind={kind}
              markerEnd={`url(#${markerPrefix}-${kind})`}
            />
          ))}
        </svg>
        <div className="degree-graph-lane">
          <h3>{l("เงื่อนไขที่ต้องดู", "Requirements")}</h3>
          {incoming.length ? (
            incoming.map((row) => (
              <div
                key={`${row.code}:${row.type}`}
                className="degree-node"
                data-graph-from=""
                data-graph-edge={row.kind}
              >
                {node(row)}
              </div>
            ))
          ) : (
            <p className="degree-graph-empty">
              {l(
                "ชุดข้อมูลไม่ได้ระบุเงื่อนไข",
                "The dataset lists no requirements.",
              )}
            </p>
          )}
        </div>
        <div className="degree-graph-lane degree-graph-selected">
          <div
            className="degree-node degree-node-current"
            data-graph-focus=""
            tabIndex={-1}
          >
            <p className="degree-focus-label">
              {l("วิชาที่เลือก", "Selected course")}
            </p>
            <h3>
              {course.code} {course.name}
            </h3>
            <p>{focusNote}</p>
          </div>
        </div>
        <div className="degree-graph-lane">
          <h3>
            {l(
              "วิชาที่ใช้วิชานี้เป็นเงื่อนไข",
              "Courses that depend on this course",
            )}
          </h3>
          {outgoing.length ? (
            outgoing.map((row) => (
              <div
                key={`${row.code}:${row.type}`}
                className="degree-node"
                data-graph-to=""
                data-graph-edge={row.kind}
              >
                {node(row)}
              </div>
            ))
          ) : (
            <p className="degree-graph-empty">
              {l(
                "ไม่พบวิชาต่อเนื่องในแผนนี้",
                "The plan lists no follow-on courses.",
              )}
            </p>
          )}
        </div>
      </div>
    </figure>
  );
}
