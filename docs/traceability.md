# Traceability

The [40-row mapping](traceability.csv) connects every [requirement](requirements.md) to architecture decisions, relevant Mark 1 evidence, specification paths and planned acceptance tests. It is an architectural-area mapping, not a claim that every listed historical record proved or caused every requirement in that area. [The acceptance matrix](acceptance-matrix.csv) defines the per-requirement planned test coverage; [the evidence ledger](evidence/mark1-evidence-ledger.md) controls the scope of each historical observation.

| Architectural area | Requirement range | Main decisions | Historical issues carried forward |
|---|---|---|---|
| Boundaries and availability | R001–R006 | ADR-001, ADR-003, ADR-006 | Tracker/control success differs from media/output; controlled relay success does not establish automatic fallback. |
| Media, authority and retention | R007–R016 | ADR-001, ADR-002, ADR-003, ADR-006 | Producer/viewer capability differs; live object authenticity, bounded history and source authority need explicit contracts. |
| Connectivity and capacity | R017–R023 | ADR-004 | Per-role recovery, negotiation duplication, restricted routes, relay reservation, home router and certificate lifecycle limits. |
| Output and device state | R024–R030 | ADR-005, ADR-006 | Audio reserve mislabeled as picture reserve, obstructing waiting UI, compulsory delay, pause/visibility/decoder ambiguity. |
| Assurance and operation | R031–R040 | ADR-002, ADR-004, ADR-006 | Scope/pinning, same-NAT versus external tests, insufficient small probes, tool permissions and unverified performance claims. |

The transport-pooling feasibility obligation spans R008/R009/R017/R018/R020/R023/R025/R031/R035 and T033. Read [the protocol](../specs/protocol.md) and [wire design](media-and-bittorrent.md) together: the actual BT wire is standard, while the reusable browser transport/session adapter is a Same End-specific profile requiring interoperability tests.

A test status of planned is not evidence. When implementation begins, each run must identify exact revision/configuration, environment, route, measured values and units, sample size, limitations and safe evidence paths. Use [the result schema](../specs/schemas/test-result.schema.json). The documentation validator checks coverage and structural consistency only. Stateful security, timing, output and physical network acceptance remain future work.

When changing a requirement, update its ADR, protocol/schema if applicable, test case, both matrices and support/operations documents. Preserve historical records and mark superseded hypotheses rather than deleting them. A later successful run does not erase an earlier failure or broaden its network/device scope.
