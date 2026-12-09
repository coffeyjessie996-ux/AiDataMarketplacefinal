# Companion Factory — product architecture and implementation roadmap

Status: product design and UI prototype; not a production-ready service.

## Product structure

One shared platform with two separated product divisions:

1. Personal Companion Factory: persistent AI characters, skill acquisition, professional work, creator tools, and coordinated specialist teams.
2. Family Companion Factory: guardian-managed family spaces, age-appropriate learning companions, family routines, check-ins, and opt-in location sharing.

## Core product principles

- A companion's identity is persistent across tasks: name, appearance, personality, voice configuration, and user-approved memory remain consistent when it activates a different skill.
- Capabilities are modular. Skills are separately versioned, permission-scoped, revocable, and attributable to their publisher.
- The owner chooses whether a companion may use a skill, connect to a tool, delegate work, or share context with another companion.
- A family workspace is a separate authorization and data boundary from personal/business workspaces.
- Child-facing features are disabled until age-appropriate design, guardian authorization, security, privacy, and applicable legal reviews are complete.

## Proposed service boundaries

- Identity service: character profile, avatar, personality configuration, voice settings.
- Memory service: user-controlled memory, consent and retention controls, export and deletion workflows.
- Skill registry: signed/versioned skill manifests, publisher, capabilities, permissions, pricing and revocation.
- Runtime: model/provider adapter, tool execution, output validation, rate limits and audit events.
- Orchestrator: task planning, specialist assignment, least-privilege context sharing and result aggregation.
- Character presentation: animation state, expressions, speech playback and accessible text transcript.
- Family service: guardian/child account relationships, family policy, check-ins and location-sharing authorization.
- Billing/creator ledger: subscriptions, skill licensing, creator attribution and payout controls.

## Identity continuity

The runtime must load a stable character identity separately from task-specific skill context. A task may change the active capability set but must not silently rewrite the character's identity, voice, or persistent memory. Skills receive only the minimum context required for their assigned task. Cross-character sharing requires an explicit policy decision and an audit event.

## Family safety and location design

- Location sharing is off by default and requires explicit guardian setup and operating-system permission.
- Sharing must be visible to the participating family member in an age-appropriate way; no covert tracking.
- Location records are sensitive data: minimize collection, use short retention, encrypt in transit and at rest, restrict access, log access, and provide pause/revoke controls.
- Avoid storing precise location when a coarse arrival/departure event is sufficient.
- No location map, emergency claim, or live tracking feature is production-ready in this prototype.
- Child accounts must not be exposed to creator marketplace or unrestricted public discovery by default.
- Human guardian oversight is not a replacement for emergency services.

## Security and compliance gates before launch

- Threat model and authorization review.
- Data-flow inventory and privacy impact assessment.
- Child privacy/legal review, including COPPA applicability and state law review.
- Secure account recovery and guardian verification.
- Consent, revocation, retention, deletion and access logging tests.
- Abuse reporting, content safety and age-appropriate interaction testing.
- Independent penetration test before enabling family location features.

## Current implementation status

Implemented on the feature branch:
- Living Genie visual launcher and navigation shell.
- Personal Companion Factory landing page and local-only character concept builder.
- Family Hub static product preview with explicit non-collection notice and safety boundaries.
- No live model conversation, voice synthesis, account persistence, skill execution, billing, family accounts, or location tracking.

## Delivery sequence

1. Review and merge the current UI work only after CI/build validation.
2. Add authentication, tenant boundaries and persistent character profiles.
3. Implement a model-agnostic conversation runtime with identity continuity.
4. Add a permissioned skill manifest and sandboxed tool execution.
5. Add auditable multi-agent orchestration and owner approvals.
6. Add animation/voice adapters with text fallback and accessibility support.
7. Launch personal product beta and creator skill registry.
8. Complete child-safety, privacy, security and legal reviews before building/activating family accounts or location services.
9. Add guardian-controlled family services and opt-in location sharing only after those gates pass.

## IP note

This document records product requirements and a proposed architecture. It does not establish novelty, patentability, inventorship, ownership, or patent-pending status. A patent professional should evaluate specific technical implementations and prior art before filing.
