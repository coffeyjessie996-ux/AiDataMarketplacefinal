# Buyer Deal Room, Payment Gate, Audit Trail & White-Label Settings

## Status

Implemented on `feature/buyer-deal-room-payment-gate` and verified by the latest API tests, API/web builds, Node 20/22 build matrix, and CodeQL checks. The pull request remains draft and is not deployed to production. Database migrations remain unapplied. Authenticated storage runtime tests and disposable-database migration validation remain rollout prerequisites.

## Existing architecture discovered

- The API is an Express application in `apps/api/src/index.ts`, with Prisma/PostgreSQL.
- Dataset-product administration is in `apps/api/src/routes/dataset-products.ts`.
- Commercial deal records and eight internal deal-control gates are in `apps/api/src/routes/deal-control.ts`.
- Existing Stripe checkout and `/webhooks/stripe` handling verify Stripe's signature, payment status, amount, currency, buyer, dataset, and order metadata before marking an order `PAID`. Browser redirects do not mark orders paid.
- The existing `/orders/:id/download` route already requires the authenticated buyer's `PAID` order and checks publication, license, product tag, and source-rights evidence. Preserve these protections and extend them; do not create a parallel weaker download route.
- API credential entitlement creation in `apps/api/src/routes/api-access.ts` currently allows a paid order or active subscription, while API reads recheck product eligibility and entitlement. The new five-point deal-room checklist must be enforced consistently at entitlement creation and every API delivery, including subscription-based access where applicable.
- The current Deal Control router is administrator-only and has eight internal operational gates. These are not the requested five buyer-facing commercial checks. Buyer-facing deal-room access must be authenticated and scoped to the specific buyer/deal, not exposed through the admin router.
- Existing tests in `apps/api/test/stripe-checkout-security.test.mjs` assert the signed-webhook and paid-order download protections. Extend these tests rather than weakening or replacing them.

## Buyer Deal Room experience

A buyer-facing deal room should be opened using an unguessable, revocable deal-room token or authenticated buyer ownership check. It must never rely on a dataset ID alone as authorization.

The room shows:
- Dataset title, plain-language description, source/provenance summary, last-updated timestamp, license/use restrictions, and known limitations.
- Schema preview: column/field name, logical type, description, nullable indicator, and permitted sample status.
- At most five sanitized preview rows. The preview must be generated from explicitly allowlisted fields, omit secrets and personal/sensitive data, and be unavailable when no approved preview exists.
- The five mandatory commercial checks: Identified Payer, Signed Scope, Agreed Fee, Acceptance Criteria, and Payment Status. Each has a status, evidence reference, and last-updated timestamp.
- Certificate download, full dataset download, and API access controls.

## Hard release gate

The server is the sole authority for release. Hiding/disabling a button in the browser is presentation only.

The full-file and API entitlement checks must fail closed unless all required commercial checks are satisfied and the associated invoice/payment is confirmed as PAID. In particular:
1. Identified payer is recorded and verified.
2. Signed scope has a recorded signed-document reference and signer/date metadata.
3. Agreed fee and currency match the invoice/order amount.
4. Acceptance criteria are recorded and approved for the delivery.
5. Payment is PAID based on a verified Stripe event or a documented administrator override.

Stripe processing requirements:
- Verify webhook signatures against the raw request body and configured webhook secret.
- Only accept the appropriate successful payment event for the relevant invoice/payment intent/checkout session.
- Verify currency, amount, deal/order association, and processor identifiers before marking paid.
- Make event handling idempotent; persist Stripe event IDs and reject duplicate processing.
- Refunds, disputes, chargebacks, and payment reversals must revoke or suspend access according to the agreed license and policy.
- Never treat a browser redirect, client-side flag, invoice-issued event, or unverified manual note as proof of payment.

Administrator override:
- Admin-only endpoint, requiring an explicit reason and evidence reference.
- Record actor ID, timestamp, prior state, new state, and reference.
- Do not allow override to silently rewrite Stripe state; represent it as a distinct audited payment-verification method.
- Access should still require the other four checks.

All file and API delivery endpoints must call the same server-side deal-room entitlement function before returning bytes, signed URLs, or API credentials. Integrate it into the existing `/orders/:id/download`, API entitlement-creation, and `/api-access/v1/datasets/:datasetId` paths. Keep existing paid-order checks in place as a second independent requirement; do not let a new manual override bypass buyer ownership, source-rights, publication, license, or product-quality gates. Any existing delivery route that does not use this shared check must be updated before the feature is considered complete.

## Evidence and Audit Trail

Create an append-only audit record for at least:
- buyer room view (avoid logging unnecessary personal data; capture buyer/deal identifiers and timestamp),
- certificate download,
- payment confirmation / payment reversal,
- administrator override,
- full dataset file release,
- API credential issuance and material API access events.

Each event should contain an immutable ID, event type, deal/dataset/order references, actor type and ID where known, UTC timestamp, outcome, and minimal structured metadata. Do not store raw payment credentials, full file contents, access tokens, or sensitive preview values in audit metadata. Audit writes for payment confirmation and file release should be transactionally coupled to the corresponding state change or release authorization. Use retention and access controls appropriate to commercial/legal evidence.

## White-label Organization Settings

Add an organization settings surface scoped to the authenticated vendor/organization:
- Logo upload with MIME/type and size validation; store in private object storage and serve only through safe, controlled access.
- Brand color validated as a six-digit hex color; apply only to the vendor's own room.
- Custom legal/NDA text with version, editor, and updated timestamp.
- Preview the branded room before publishing changes.

Do not treat custom legal/NDA text as legal advice or automatically assert that a buyer has agreed to it. Store the exact version presented and record affirmative acceptance, signer identity, and timestamp where an electronic acceptance workflow is implemented. Legal text changes must not retroactively alter an already signed scope.

## Suggested persistence additions

Before adding models, reconcile against existing Prisma models and migrations to avoid duplicating deal, order, entitlement, event, or organization concepts. Likely additions or extensions:
- deal-room configuration/access token (hashed at rest, revocable, expires),
- commercial checklist records or a typed extension of existing deal gates,
- payment verification source and processor event IDs with uniqueness constraints,
- append-only buyer evidence/audit events,
- organization branding and versioned legal text,
- dataset schema/preview metadata with explicit allowlists and approval state.

Use migrations; do not edit production data manually. Keep payment and access state transitions auditable and idempotent.

## Acceptance tests

1. Unauthenticated and unrelated buyers cannot view a deal room or infer dataset contents.
2. Schema and at-most-five-row preview are visible only when approved; restricted fields never appear.
3. Each of the five checks is visible with status and evidence.
4. Full download and API access are denied when any required check is incomplete, failed, conditional, or payment is not PAID.
5. A forged client-side PAID flag cannot unlock anything.
6. Invalid Stripe signatures, mismatched amount/currency/deal, and duplicate events cannot grant access.
7. A valid verified payment updates the payment state once and writes an audit event.
8. Admin override requires admin role, reason, evidence reference, and writes an audit event; it cannot bypass the other four checks.
9. Refund/reversal/dispute handling suspends or revokes entitlements as specified.
10. Every certificate download, file release, and relevant API access writes an audit event.
11. Vendor A cannot read or alter Vendor B's branding or legal text.
12. Logo uploads reject unsafe file types and excessive size; invalid brand colors are rejected.
13. Legal text is versioned; the buyer's accepted version is preserved.
14. Automated tests cover authorization, webhook signature verification, idempotency, and race conditions around payment and file release.

## Release sequence

1. Trace every current dataset download, order fulfillment, API entitlement, and Stripe webhook path.
2. Add schema/migrations and shared entitlement/audit services.
3. Add verified webhook and audited admin override integration.
4. Add buyer-facing deal room API and sanitized preview.
5. Add buyer room UI and disabled/locked states.
6. Add vendor-scoped branding settings and safe logo storage.
7. Run API/web tests, migration checks, build, and deployment smoke tests.
8. Merge to `main` and deploy only after review and successful checks. Do not change DNS, billing, or production configuration as part of this feature without separate approval.

## Definition of done

The feature is not complete until every delivery route enforces the same server-side gate, audit events are persisted, vendor isolation is tested, Stripe events are verified and idempotent, and the buyer-facing and vendor settings flows pass tests. A visible lock icon alone is not completion.


## Route audit findings — December 20, 2026

The implementation review confirmed these concrete integration points:

- `apps/api/src/index.ts` owns `GET /orders/:id`, `POST /orders`, the signed Stripe webhook, and `GET /orders/:id/download`. The download handler checks the authenticated buyer, PAID order, published dataset, license, factory/product tags, source-rights review evidence, and the attached source-record set. The new commercial gate must run before record retrieval and response streaming, while retaining every existing check.
- `apps/api/src/routes/api-access.ts` creates API entitlements at `POST /credentials/:credentialId/entitlements/:datasetId` and serves API data at `GET /v1/datasets/:datasetId`. Entitlement creation currently accepts either a PAID order or active subscription; API reads then recheck credential, entitlement, product gate, source eligibility, and quotas. A new deal-room gate must be checked both when an entitlement is created and on every API read. Subscription access must not silently bypass an order-linked deal room when that dataset is sold under a deal-room contract.
- `DealControlRecord` currently has no order or dataset foreign key, no signed-scope metadata, and no buyer-facing room configuration. Its existing gates are operational checks and must not be repurposed as proof that a buyer signed a scope or accepted terms.
- The current order model has no Stripe checkout-session, payment-intent, or webhook-event fields. Stripe webhook handling verifies the Checkout session against the stored order and uses a conditional PENDING-to-PAID update, but does not persist the Stripe event ID on the order. A new payment-event ledger needs a unique processor event ID and an order/deal association before it can support idempotent evidence and reversal processing.
- The current API credential creation path is buyer-owned and secret-key hashes are stored, but entitlements are dataset-level. The common release check therefore needs to resolve the buyer's qualifying order/deal before an API response is served; checking only that an entitlement row is ACTIVE is insufficient for the requested commercial checklist.

### Implementation sequencing refinement

1. Add a first-class buyer deal-room record linked to a specific order and dataset, with buyer and vendor ownership, typed commercial-check state, signed-scope evidence/version, agreed fee/currency, acceptance criteria, and payment verification source.
2. Add a unique Stripe webhook event ledger and append-only audit events; make payment state transitions transactional and idempotent. Add reversal handling before enabling paid delivery through this new path.
3. Add one shared server-side authorization service and call it from both the existing file-download handler and API entitlement/read handlers. Preserve all existing ownership, PAID-order/subscription policy, publication, license, product-quality, source-rights, and quota checks.
4. Only then expose buyer room and organization-branding endpoints/UI. Keep schema preview allowlisted and capped at five rows.

This paragraph records the state at the initial route-audit stage. Subsequent commits on this feature branch have added the shared release check to the existing file-download and API entitlement/read paths; see the implementation progress section below. The migration is still unapplied, and no buyer UI or production deployment has been made.


## Persistence foundation added — December 20, 2026

The feature branch now contains an additive Prisma schema and SQL migration at `apps/api/prisma/migrations/20261220150000_buyer_deal_room_foundation/migration.sql`:

- `BuyerDealRoom`: one-to-one with an order, and explicitly linked to its dataset, buyer, and vendor. Stores payer verification, signed-scope reference/version/signer/time, agreed fee/currency, acceptance criteria/status, and payment verification method/status.
- `BuyerDealRoomAuditEvent`: append-oriented room event record with actor, event type, outcome, UTC timestamp, and structured metadata.
- `StripeWebhookEvent`: unique Stripe event ID, type, related order, payload digest, processing state, and timestamps to support idempotent handling without persisting raw payment payloads.
- `OrganizationBranding`: vendor-scoped logo object key, validated brand color, and versioned legal/NDA text.

The migration enables row-level security and revokes direct access from public/anonymous/authenticated database roles, following the repository's existing privileged-server pattern. The SQL has not been applied to any database. Subsequent feature-branch commits added server-side checks to existing download and API delivery paths, plus successful-release audit writes. Stripe webhook idempotency, payment reversal handling, buyer-facing APIs/UI, branding UI, and legal acceptance remain incomplete. Prisma generation/validation and migration execution remain required before treating this foundation as deployable.

Before route implementation, enforce cross-record consistency in the service layer: the room's order must belong to its buyer, reference the same dataset, and the vendor must be that dataset's seller. Also ensure audit events are append-only through the API and database privilege design; never allow a client to write audit rows directly.


## Implementation progress — December 20, 2026

The feature branch now includes a shared server-side release service at `apps/api/src/services/buyer-deal-room-gate.ts`. When a BuyerDealRoom exists for an order, it checks:
- Buyer, vendor, dataset, and order consistency.
- Verified payer identity with payer name and email.
- Signed scope reference, version, signer, and signing timestamp.
- Agreed fee and currency equal to the order amount and currency.
- Approved acceptance criteria with non-empty criteria text.
- Payment verified as PAID with a verification timestamp, or an OVERRIDDEN state with a documented reason and evidence reference.

An administrator override can satisfy only the payment condition. It does not bypass the other commercial checks. A legacy order with no BuyerDealRoom retains the existing delivery policy.

The shared service is now called by:
- `GET /orders/:id/download`, before full dataset release.
- API entitlement creation, when a buyer's qualifying paid order has a deal room.
- `GET /api-access/v1/datasets/:datasetId`, checking room-linked paid orders on each API read.

Successful file releases create a `FILE_RELEASED` audit event. Successful API reads create an `API_ACCESS_GRANTED` event within the same database transaction as the usage/metering update.

This is partial implementation, not a completed commercial release system. Room creation/update/view endpoints, certificate/view audit events, payment webhook event-ledger processing, reversal/dispute handling, administrator override endpoint, buyer UI, allowlisted five-row preview, branding endpoints/UI, and legal acceptance capture remain outstanding. The database migration has not been applied, and the latest commit still requires CI verification.


## Stripe event processing progress — December 20, 2026

Marketplace order checkout events now create a unique StripeWebhookEvent row in the same database transaction as the order/deal-room state changes. The Stripe event ID uniqueness constraint makes a replay idempotent; duplicate event inserts return an acknowledged duplicate response. The raw signed payload is represented by a SHA-256 digest, not stored as raw payment payload.

For paid checkout events, the transaction stores the Stripe PaymentIntent reference on the order, marks the order PAID, marks an existing deal room payment PAID with the webhook verification method and timestamp, and writes a PAYMENT_CONFIRMED audit event. Failed/expired checkout events are also recorded and write a PAYMENT_FAILED audit event when a room exists.

Signed `charge.refunded` events are mapped to orders through the stored PaymentIntent reference. A refund with a positive refunded amount changes the order to REFUNDED, changes an existing room payment status to REVERSED, and records PAYMENT_REVERSED. This deliberately revokes delivery after any partial or full refund; any partial-refund exception policy would need an explicit product decision and implementation.

The Order PaymentIntent field is introduced by a separate additive migration. Both the original Buyer Deal Room migration and this new migration remain unapplied. Existing payments made before this field is populated cannot be mapped to refund events by this new handler. The admin override endpoint and authorization/audit workflow are implemented on this feature branch; they are not deployed.


## Administrator override progress — December 20, 2026

An admin-only endpoint now accepts a payment override only when the caller's authenticated role is `admin`, a reason of at least 20 characters is supplied, and an evidence reference is supplied. It only changes a currently PENDING payment; reversed payments are explicitly not eligible. The room state update and PAYMENT_ADMIN_OVERRIDE audit event are written in one database transaction with actor ID, previous/new status, reason, evidence reference, and linked order/buyer/dataset/vendor IDs.

The shared release gate still independently checks payer identity, signed scope, agreed fee, and approved acceptance criteria. The override does not bypass those conditions. The endpoint is implemented on the feature branch and is not deployed.


## Buyer room and vendor branding API/UI progress — December 21, 2026

The branch now adds `apps/api/src/routes/buyer-deal-rooms.ts`, mounted at `/buyer-deal-rooms` behind authentication.

- `GET /buyer-deal-rooms/:roomId` is restricted to the room's recorded buyer or vendor. It checks that the room vendor is the dataset seller and that the order buyer matches the room buyer before returning any room details.
- The response includes the five commercial check statuses, release eligibility, order and dataset metadata, the vendor's saved brand color and legal-text version, and a logo-configured boolean. It does not expose the private logo object key.
- Successful room views create a `ROOM_VIEWED` audit event with the authenticated actor and timestamp.
- `GET /buyer-deal-rooms/vendor/branding` and `PUT /buyer-deal-rooms/vendor/branding` are restricted to seller/admin accounts. Brand colors are six-digit hex values; legal text is capped at 12,000 characters; changes to legal text increment its version.
- Buyer UI: `apps/web/app/buyer-deal-room/[roomId]/page.tsx` displays the five checks, commercial record, current vendor terms, preview availability, and audit events.
- Vendor UI: `apps/web/app/vendor/branding/page.tsx` allows the seller to update brand color and legal/NDA text.

The buyer room deliberately reports that no preview is available until an approved, sanitized preview asset exists. It does not fabricate rows or expose the full dataset. Logo upload/storage and signed image delivery are not implemented; the UI makes that limitation explicit. The legal text is displayed for review only. Versioned scope and acceptance-criteria confirmations are now recorded separately as explicit buyer/vendor assent; they are not represented as certified e-signatures.

The new static regression test is `apps/api/test/buyer-deal-room-api.test.mjs`. The current feature branch head is tracked in PR #218. Its latest observed GitHub Actions workflows passed: API tests, marketplace build/tests, web build, and CodeQL security analysis. The SQL migrations remain unapplied. No production deployment or main-branch change has occurred.


## Follow-up verification and navigation — December 21, 2026

- Added the vendor branding workspace link to the seller/admin dashboard navigation so the new settings page is discoverable after sign-in.
- The Buyer Deal Room UI now renders an explicitly disabled full-dataset/API delivery control. The visual control does not grant access; the existing server-side gate remains authoritative.
- GitHub Actions for the immediately preceding UI/API head (`c9e41c7179987722294bb8a3cb79bc488f15da67`) completed successfully: API tests/build, web build, Node 20 build, Node 22 build, CodeQL JavaScript/TypeScript analysis, and CodeQL Actions analysis. The dashboard-navigation commit is newer; its own checks must be observed before merge.

### Supabase Storage requirements before enabling logo upload

The repository currently has no configured Storage bucket or server-side upload implementation. Do not make a bucket public and do not put a Supabase service-role key in a `NEXT_PUBLIC_*` variable. Supabase documents that private buckets require authenticated access or time-limited signed URLs; signed upload URLs are valid for two hours. Bucket-level MIME and size restrictions should be enforced.

Recommended implementation prerequisites:
- Create a private `vendor-logos` bucket with a strict 1 MB maximum and only PNG, JPEG, and WebP MIME types.
- Configure server-only Supabase URL and service credential in the API runtime, never the browser bundle.
- Issue a signed upload URL only after seller authentication; restrict object paths to the authenticated seller's own folder and use random object names.
- Confirm successful upload before persisting the object key; do not accept arbitrary client-supplied keys.
- Serve buyer-room logos through a short-lived signed read URL after verifying the deal-room buyer/vendor relationship.
- Add upload size/type checks, ownership tests, expiry/error handling, and audit events before enabling the file picker.

### Dataset preview requirements

No dataset table currently stores an approved preview schema or preview rows. Do not derive a preview from descriptive metadata or expose production source rows directly. The preview feature needs an explicit seller/admin review record containing a sanitized schema and no more than five sample rows, with documented source rights, PII review, and approval timestamp/actor. Until that record exists, the Buyer Deal Room correctly reports preview unavailable.


## Versioned scope and acceptance evidence

- Vendors can publish a versioned scope proposal and versioned acceptance criteria in the authenticated deal room.
- The API hashes the exact proposal content and reference. Buyer and vendor must each explicitly accept the same version and hash using the authenticated account name.
- Each assent is stored as an immutable `BuyerDealRoomAgreement` record with party role, actor, signer name, version, SHA-256 content hash, legal-text version and SHA-256 hash, and timestamp. Duplicate assent for the same party/version is rejected.
- The room marks scope `SIGNED` and acceptance criteria `APPROVED` only after both recorded parties accept the same current version. Replacing a proposal creates a new version and requires fresh assent.
- This is an auditable electronic acceptance record, not a claim that the platform provides a legally certified e-signature service. Legal enforceability and the legal wording require review before production use.
- These schema changes are a pending migration. They have not been applied to any database, and the production deployment remains unchanged.


## Remaining audit and release work — December 21, 2026

- Dataset file release is audited with a `FILE_RELEASED` event after the server-side commercial gate succeeds. API access grants are audited with `API_ACCESS_GRANTED`; room reads are audited with `ROOM_VIEWED`.
- No certificate generation or certificate-download route currently exists in this repository. Therefore certificate-download audit events are not yet implemented; do not imply that certificates can currently be downloaded.
- The present download route returns the purchased dataset in CSV, JSON, NDJSON, or TSV formats. The Deal Room does not yet offer a separate certificate artifact.
- Secure vendor-logo upload and private signed-image delivery remain disabled until the server-side storage integration and bucket ownership controls are configured and tested.
- A schema/data preview remains unavailable until a seller/admin-approved, rights-cleared, PII-reviewed preview record is implemented. No sample rows are fabricated.
- The current agreement workflow requires explicit acceptance by both the recorded buyer and vendor for the same document version and content hash. It is an auditable acceptance record, not a legally certified e-signature service.
- All migrations are still pending. CI success does not substitute for migration testing against a disposable/non-production database, review of legal terms, or production approval.


## December 21 preview workflow addition
- Seller submits a versioned preview schema and no more than five rows with source-rights evidence and a privacy/PII review statement.
- The API rejects oversized payloads and obvious sensitive field names, and keeps every submission pending until an administrator approves it.
- Approval requires a seller-linked DatasetRightsReview record and a substantive reviewer note; the approval actor/time and evidence reference are written to the room audit trail.
- Buyers see only approved preview content. This is a review gate, not an automated legal determination: an administrator must verify the underlying license and data contents.
- Logo upload remains disabled until private vendor-scoped Supabase Storage configuration can be verified. Certificate download auditing remains out of scope because the repository has no certificate generation/download route.


## December 21 administrator preview-review hardening
- The Deal Room API now explicitly identifies administrator viewers so the administrator review panel is reachable only for authenticated administrator accounts.
- Preview approval requires a seller-linked DatasetRightsReview record with non-empty source, terms URL, and evidence note; an empty placeholder record is insufficient.
- This is still a human review checkpoint, not proof that the underlying source license permits resale or that every row is free of personal/confidential data. The reviewer must inspect the actual source terms and submitted rows before approval.
- Secure logo storage remains blocked on verified private Supabase Storage provisioning and tested server-side signed upload/download handling. No bucket, credentials, or production storage changes have been made.


## Private vendor logo storage implementation (December 21, 2026)

- Provisioned Supabase Storage bucket `vendor-logos` as private, with a 1 MiB object limit and PNG/JPEG/WebP MIME allowlist.
- API issues short-lived signed upload URLs only to authenticated seller/admin accounts. Object paths are generated server-side under the authenticated user's ID; the service-role/secret credential is never sent to the browser.
- Finalization checks the object exists in Storage, its MIME type matches its extension, its size is non-zero and no larger than 1 MiB, and its path belongs to the authenticated vendor before saving the object key.
- Buyer Deal Room responses receive a five-minute signed read URL only when the stored object key belongs to the room's recorded vendor. No public object URL is created.
- Branding update requests cannot set an arbitrary storage object key.
- Vendor UI uploads the file directly to the signed URL and then asks the API to verify and persist the object reference. Buyer UI displays only the short-lived signed read URL.
- Required deployment variables: `SUPABASE_URL` and either `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_SECRET_KEY`. They must be configured server-side on the API deployment. If absent, logo upload fails closed; brand color and legal text remain usable.
- Old logo objects are not automatically deleted when replaced, to avoid deleting a logo still referenced by an active room. Retention/cleanup should be a separate controlled operation.

## Certificate download audit status

There is no certificate generator or certificate-download endpoint in this application. Therefore no `CERTIFICATE_DOWNLOADED` event is emitted: recording one would falsely imply that a certificate existed and was downloaded. Buyer views, payment confirmation, file release and API access are audited. If a certificate feature is later added, its download handler must write the audit event only after successfully streaming the actual certificate.

## Remaining launch validation

- Verify the API deployment has the required server-only Supabase variables without exposing their values.
- Run the new logo-storage regression tests and all existing CI checks on the feature branch.
- Exercise an authenticated seller upload, buyer room signed display, cross-vendor denial, unsupported MIME rejection, and oversized object rejection against the private bucket.
- Keep this PR draft and do not merge or deploy until the checks and runtime test are successful.
