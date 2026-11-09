# Startup delivery policy

Architecture and qualification scope: [ADR-045](../../../docs/decisions/045-startup-delivery-policy.md).

The room service supplies a version 1 delivery policy in `/api/config`. It is a bounded configuration snapshot, not a bandwidth measurement or capacity guarantee. Each device continues to make its own admissions from its own verified delivery observations. Missing, malformed, unsupported, incomplete or out-of-range policy falls back atomically to the original conservative defaults, so older configuration remains usable.

The configurable fields are `videoTargetSeconds` (30–300), `audioTargetSeconds` (30–300), `imageTargetSeconds` (10–120), `imageProbeMs` (30000–600000), `audioProbeMs` (60000–600000), and `videoProbeMs` (120000–600000), plus `version: 1`. All values are integers. Image target cannot exceed video target; probe intervals must be ordered image ≤ audio ≤ video. The default values are 180, 180, 60 seconds and 30000, 60000, 120000 ms respectively. Every key is required and extra keys are rejected.

Set `PILOT_DELIVERY_POLICY_JSON` on the local server or on the deployment command to pass the `DeliveryPolicyJson` CloudFormation parameter. The deployment command preserves an existing parameter when omitted. The coordinator validates again; an invalid value uses defaults. The settings are public configuration, not a secret. A deployed change takes effect for new page loads, not active sessions. There is no polling, revision freshness or expiry guarantee.

The per-room owner retains reservations, charges and generation fences during engine or path renewal. New rooms use the startup snapshot. Hard object and rolling resource ceilings, audio-health reserve, probe sizes, transfer deadlines and overshoot lock are unchanged. This policy does not alter explicit user pause, reading or typing behavior. Unit, deployed configuration and independent device/network checks are still required before claiming operational benefit.
