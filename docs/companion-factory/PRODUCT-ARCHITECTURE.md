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

## Character voice and multilingual speech

The first Companion Factory character will use a friendly futuristic robot voice as its signature style: clearly synthetic/electronic, expressive and warm, but easy to understand. This is a voice direction, not a claim that speech synthesis is currently connected.

- Voice is a persistent character setting, separate from the selected skill or task.
- The same voice identity and speaking manner should carry across supported languages; pronunciation and prosody may adapt naturally for each language.
- Provide automatic language detection plus a manual language selector and an explicit preferred-language setting.
- Support localized speech, matching subtitles/transcripts, and a text-only fallback when a language or voice is unavailable.
- Do not claim universal language coverage. Show only languages and voice qualities actually supported by the configured speech provider, and disclose when a fallback voice is used.
- Keep user-facing controls for voice on/off, playback speed, volume, and subtitle visibility.
- Obtain provider approval/consent for any voice cloning; do not imitate a real person's voice without authorization.
- For family/child experiences, use age-appropriate voices and stricter content, privacy, and recording controls. Do not retain raw audio by default.

### First character introduction

“Greetings, human! I am your personal AI companion. My systems are online, my personality is activated, and I am ready to assist you. What shall we create today?”

The launch introduction should be translated and voiced only in languages supported by the selected speech provider. Translations should be reviewed for meaning and natural phrasing rather than relying solely on literal word substitution.

## Proposed service boundaries

- Identity service: character profile, avatar, personality configuration, voice settings.
- Memory service: user-controlled memory, consent and retention controls, export and deletion workflows.
- Skill registry: signed/versioned skill manifests, publisher, capabilities, permissions, pricing and revocation.
- Runtime: model/provider adapter, tool execution, output validation, rate limits and audit events.
- Speech service: provider adapter, language/voice capability registry, synthesis, playback metadata, transcript/subtitle alignment and text fallback.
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
- Companion 3D avatar prototype with procedural WebGL geometry, articulated limb movement and interactive rotation.
- LS launcher with browser-based spoken greeting, device-voice selection, language selection from voices installed on the device, and locally saved voice preferences.

Not yet implemented or connected:
- Live model conversation, provider-backed speech synthesis, consistent cross-language voice identity, audio recording, or subtitle synchronization. The current greeting uses browser SpeechSynthesis only; available voices and languages depend on the user's device.
- Account persistence, production skill execution, billing, family accounts, or location tracking.
- A public purchase flow or live customer checkout.

## Delivery sequence

1. Review and merge the current UI work only after CI/build validation.
2. Add authentication, tenant boundaries and persistent character profiles.
3. Implement a model-agnostic conversation runtime with identity continuity.
4. Add a permissioned skill manifest and sandboxed tool execution.
5. Add auditable multi-agent orchestration and owner approvals.
6. Add speech-provider adapter and language/voice capability registry; build robot-voice synthesis, subtitles and text fallback, then test supported languages with native-quality review.
7. Launch personal product beta and creator skill registry.
8. Complete child-safety, privacy, security and legal reviews before building/activating family accounts or location services.
9. Add guardian-controlled family services and opt-in location sharing only after those gates pass.

## IP note

This document records product requirements and a proposed architecture. It does not establish novelty, patentability, inventorship, ownership, or patent-pending status. A patent professional should evaluate specific technical implementations and prior art before filing.
