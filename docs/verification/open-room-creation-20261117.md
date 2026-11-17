# Ordinary room creation

The old public coordinator allowed three creations per address in ten minutes and 100 public creations across the site per UTC day. Its daily record reached exactly 100 on 17 November. Removing those counters unblocked both homepage creation paths. Historical counter rows can expire naturally.

New rooms use an independently allocated 128-bit identifier and a conditional write. No global room slot or frequency counter participates in ordinary creation. The original prefixed invitations still resolve to their existing records and the private description-pilot slots remain separate. The eight-person participant limit applies within each room.

The directory uses a keys-only index for newly listed rooms. It rechecks each room against the current record before returning any listing or invitation. The old slots remain visible to existing hosts who chose to list. New listings may take time to appear. Individual room links continue to work during that interval. An unlisted room is absent from the public index. The index contains room references only.

Stage the index on the existing table, wait for its ACTIVE status, give the coordinator permission to query that index and install the Editor that accepts both room ID formats, then switch room creation. After standalone IDs exist, a rollback must retain read support for both ID formats. Verify ordinary homepage creation and an opt-in listing and withdrawal on the deployed coordinator. Payload size, real database capacity and the number of people in a single room are separate from creation quotas.
