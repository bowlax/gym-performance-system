# Gym Performance System -- Project Design Document

**Methodology:** Righting Software (The Method)  
**Status:** Phase 1 complete -- Phase 2 in progress  
**Last updated:** July 2026

---

## 1. Mission Statement

To make the performance and progression of members measurable over time, enabling both individuals to understand their development and gym management to make evidence-based decisions about programme design and organisational direction.

---

## 2. Stakeholders

| Stakeholder | Description |
|---|---|
| **Members** | All gym members who train. Treated equally for now. Veterans group noted but not specialised yet. |
| **Coaches** | Three in total. Operational and member-facing. No member assignment -- all coaches can see all members. Coaches can only see members who have chosen to sync. |
| **Owner** | Single person. Also a coach in practice, but always accesses the system in a management/strategic capacity. Has a superset of all access. |

---

## 3. Use Cases

### Member Use Cases
1. Record a training session and what was done in it
2. Record a personal best against an exercise
3. View their own progression over time
4. View their current personal bests
5. Review progress against a current goal
6. View their consistency over time — calendar heat map on the Board (binary session-day cells; iOS and web kept consistent; see `docs/design-system.md`)
7. Log their weight over time
8. Receive system-generated flags based on their data patterns
9. Receive commentary or guidance from a coach
10. Record an injury or difficulty *(free text, member-authored)*
11. Export their data in JSON format
12. Import previously exported data *(phase 2)*
13. Choose whether to sync data to the central store *(phase 2)*

### Coach Use Cases
1. View a member's progression over time
2. View a member's consistency and attendance
3. View a member's current personal bests
4. View a member's progress against their quarterly goals
5. View system-generated flags for a member
6. Add commentary or guidance against a flag or member record
7. Set a quarterly goal for a member *(coach-owned, member is consumer only)*
8. View a member's recorded injuries and difficulties

### Owner Use Cases
1. View patterns across all members -- progression, plateaus, disengagement
2. View a member's weight trend
3. View attendance and consistency trends across the gym
4. View aggregate performance data across all members
5. View system-generated flags across the whole gym
6. Manage member records -- adding and deactivating members
7. Manage coach accounts and access

### System Use Cases
1. Detect patterns in member data and generate flags -- attendance drops, progression plateaus, PB streaks, goal trajectory
2. Deliver flags to relevant coaches and owner
3. Notify a member when coaching commentary is received
4. Evaluate and track member progress against quarterly goals over time
5. Aggregate member data into gym-wide views for the owner
6. Sync member data between local device store and central store *(phase 2)*

---

## 4. Core Use Cases

These are the smallest set that define the essence of the system. Every architectural component must serve at least one of them.

1. **A member's performance is recorded and made meaningful over time**
2. **That meaning is surfaced to the right person at the right time**
3. **Collective performance patterns reveal the effectiveness of the gym's programme**

> **Note:** Core use case 3 cannot be delivered until data is centralised. Phase 1 delivers core use cases 1 and 2 only. Core use case 3 is limited to syncing members in phase 2 -- members who have opted out of sync are invisible to coaches and the owner.

---

## 5. Volatility Register

Each volatility is encapsulated by a specific component. Changes to any of these should require changes only to the component that encapsulates them.

| # | Volatility | Encapsulated By |
|---|---|---|
| 1 | User types and roles | Access Control utility |
| 2 | Client platform | Client layer surfaces and platforms |
| 3 | Data location and sync behaviour | Resource Access layer + Resource layer + Sync Manager utility |
| 4 | Exercise definitions and PB rules | Exercise Registry + Configuration Data Access |
| 5 | Flag and insight rules | Insight Engine |
| 6 | Goal types | Goal Management |
| 7 | Authentication and access control | Access Control utility |
| 8 | Notification and delivery mechanism | Notification Manager + Notification Service Access |
| 9 | Aggregation and reporting | Aggregation Service |
| 10 | Sensitive and personal data -- privacy, access, regulatory handling | Sensitive Data Manager + Sensitive Data Access |
| 11 | Sync behaviour -- when data syncs, conflict resolution, offline handling | Sync Manager utility |

> **Note:** Volatility 3 has been reframed from "data location" to "data location and sync behaviour" to reflect the local-first architecture decision. The device is always the source of truth; the central store is an optional sync target, not a replacement.

---

## 6. Full System Architecture

Dependencies flow downward only. No component may call a component in a layer above it.

---

### Utilities
*Cross-cutting concerns consumed by all layers*

| Component | Responsibility | Status |
|---|---|---|
| **Access Control** | Enforces what each user type can see and do across the entire system | Phase 1 active |
| **Sensitive Data Manager** | Governs privacy rules, consent and regulatory handling of personal and health data | Phase 2 |
| **Notification Manager** | Determines who needs to be notified of what, and when. Decoupled from delivery mechanism | Phase 2 |
| **Sync Manager** | Manages sync state, registration status, conflict resolution rules, and offline behaviour. Knows whether a member has opted in to sync | Phase 2 |

---

### Client Layer
*Encapsulates platform volatility. Each surface connects to the same Business Logic beneath it. Implementation decisions -- one app or many -- are deferred to build time*

**Surfaces:**

| Surface | Description | Status |
|---|---|---|
| **Member Surface** | Logging sessions and PBs, viewing personal progression, receiving guidance | Phase 1 active -- iOS |
| **Coach Surface** | Viewing member data, setting goals, adding commentary, viewing flags | Phase 2 -- web |
| **Owner Surface** | Gym-wide patterns, strategic intelligence, member and coach management | Phase 2 -- web |

**Platforms:**

| Platform | Status |
|---|---|
| **iOS Platform** | Phase 1 active |
| **Web Platform** | Phase 2 |

---

### Business Logic Layer
*The rules, processes and decisions that define how the system behaves. Platform agnostic and storage agnostic*

| Component | Responsibility | Status |
|---|---|---|
| **Member Performance** | Recording and evaluating sessions, PBs and progression over time | Phase 1 active |
| **Exercise Registry** | Exercise definitions, measurement types and PB rules | Phase 1 active |
| **Goal Management** | Creating, tracking and evaluating goals of any type | Phase 2 |
| **Insight Engine** | Detecting patterns in data and generating flags. Consumes AI Model Access when available | Phase 2 |
| **Aggregation Service** | Producing gym-wide views and pattern analysis for the owner | Phase 2 |

---

### Resource Access Layer
*Knows how to talk to storage and services. Knows nothing about what the data means. Changing storage only changes this layer*

| Component | Responsibility | Status |
|---|---|---|
| **Performance Data Access** | Session, PB and progression data | Phase 1 active |
| **Member Profile Access** | Identity, role, attendance and non-sensitive member data | Phase 2 |
| **Sensitive Data Access** | Weight, injuries, health notes -- governed by Sensitive Data Manager | Phase 2 |
| **Goal Data Access** | Goal records and evaluation state | Phase 2 |
| **Configuration Data Access** | Exercise definitions, PB rules, system configuration | Phase 1 active |
| **AI Model Access** | Abstracts analytical capability -- rules-based today, LLM-powered in future | Phase 2 |
| **Notification Service Access** | Passes notifications to the delivery layer, decoupled from mechanism | Phase 2 |
| **Sync Service Access** | Handles data flow between Local Device Store and Central Data Store for syncing members | Phase 2 |

---

### Resource Layer
*Actual storage and infrastructure. The device is always the source of truth in the local-first model*

| Component | Status | Notes |
|---|---|---|
| **Local Device Store** | Phase 1 active | SwiftData, iOS 17+. Always the source of truth for all members |
| **Central Data Store** | Phase 2 | Sync target for members who have opted in. Not a replacement for local store |
| **LLM Service** | Phase 3 | AI analytical capability for Insight Engine |
| **Notification Service** | Phase 2 | Email, push or other delivery infrastructure |

---

## 7. Architecture Validation

All three core use cases were walked through the architecture as call chains. All validated cleanly with no structural gaps.

| Core Use Case | Result |
|---|---|
| A member's performance is recorded and made meaningful over time | ✅ Validated |
| That meaning is surfaced to the right person at the right time | ✅ Validated |
| Collective performance patterns reveal the effectiveness of the gym's programme | ✅ Validated -- requires Central Data Store and member sync opt-in |

---

## 8. Local-First Sync Architecture

**This is a foundational architectural decision made during phase 1 testing.**

The system uses a local-first model. The device is always the source of truth. The central store is an optional sync layer, not a replacement for local storage.

### Principles

- All data is written to the Local Device Store first, always
- The app must function fully offline at all times
- Members choose whether to sync -- sync is on by default but can be opted out
- The registration step is the sync decision -- members either identify themselves or stay anonymous and on-device only
- Non-syncing members are invisible to coaches and the owner
- Syncing members have their data available to coaches and the owner

### Registration and sync flow

```
Install app
  → Complete onboarding (set opening PBs) -- available to all members
  → "Connect your account?" prompt
      → Yes: enter name + email → verify → sync enabled → visible to coaches
      → Skip: stay anonymous → data local only → invisible to coaches
  → Board screen
  → (Can connect later from settings)
```

### Phase 1 to phase 2 migration

Members with existing phase 1 data migrate when phase 2 launches:
- On first launch of phase 2 app, prompted to connect account
- If they connect: local data syncs to central store automatically
- If they skip: nothing changes, data remains local only
- Phone change for connected members: reconnect via TeamUp (sync). Export/import for anonymous/local-only portability is phase 3 (#5 / #6)

### Multi-gym consideration

When a second gym is onboarded, `gymId` will be added to all entities. The local-first model supports this cleanly -- each installation is associated with one gym. The architecture does not need to change; only the data model gains `gymId`.

---

## 9. Phase Definitions

### Phase 1 -- iOS, On-Device, Members Only ✅ Complete

**Scope:** A member can record their sessions, track their personal bests, and view their progression over time.

**Status:** Complete. TestFlight build live. 18+ installs, 80+ sessions logged.

**Active components:**

| Layer | Components |
|---|---|
| Utilities | Access Control |
| Client | Member Surface on iOS Platform |
| Business Logic | Member Performance, Exercise Registry *(static, bundled)* |
| Resource Access | Performance Data Access, Configuration Data Access |
| Resource | Local Device Store |

**Phase 1 technical decisions:**
- SwiftData for on-device persistence (iOS 17+)
- UUID primary keys throughout -- anticipates phase 2 centralisation
- Bundle ID: `uk.co.wayoflifefitness.gymperformance`
- Developer account: Wolf Way of Life Fitness (UK limited company)
- 76+ tests passing across 4 suites
- Wolf blue (#1A5BA6) primary accent, electric yellow (#FFD600) for PB moments
- Board **training consistency** calendar heat map (iOS and member web; binary session-day colouring — see `docs/design-system.md`)
- White wolf head on black app icon
- Distributed via TestFlight -- App Store release deferred to phase 2 completion

**Phase 1 schema decisions (as built after #28):**
- `PersonalBest.setId` is optional -- supports manual entry path
- `PersonalBest.entryType` enum: `manualEntry` for writes; `sessionDerived` is legacy only (no longer written)
- **No** `isCurrent` / `wasReset` — current and lifetime are **derived** over sets + manuals
- `ExerciseReset` — one `resetAt` date per member-exercise; undoable; filters current only
- Member staleness settings on `UserIdentityModel` (via `MemberState`); default OFF
- `Exercise.pbRule` is optional -- conditioning exercises have no PB rule
- `bestWeightAndReps` PB rule uses moving weight floor -- going below current best weight is never a PB
- Deleting a set or manual entry does not promote stored rows — derivation surfaces the next best
- Session deletion removes entries and sets; PB status re-derives
- `ModelSet` naming used instead of Swift's `Set` to avoid type collision
- `#Predicate` does not support captured enum values -- filter in memory after fetch

#### Personal bests — derived model (#28, built)

Settled and shipped. Authoritative detail: `docs/data-schema.md`, `docs/supabase-schema.md`, vectors under `tests/vectors/pb-*.json`.

| Concept | Definition |
|---|---|
| Storage | `sets` + manual `personal_bests` + optional `exercise_resets.reset_at` |
| Current PB | Best where `achievedAt` > `resetAt` (if any) **and** fresh |
| Lifetime PB | Best overall (no reset / freshness filter) |
| Fresh | Before expiry of N complete calendar periods since `achievedAt`; staleness OFF = no expiry |
| Current tie-break | Equal under rule → **latest** `achievedAt` |
| Badges | Running maximum over dated records; equal **not** badged (earliest wins) |
| Reset | Date line, current only, undoable; not a flag on records |

**Deliberate decisions:** (1) existing `was_reset` rows were **not** migrated into `exercise_resets` — members redo resets. (2) Real-device data confirmed sets are a complete record (19/19 `setId`s resolved); derivation reads sets, not session PB rows. Orphan PB rows without sets would lose history and need revisiting.

#### Training consistency visualisation (Board)

The Board's **training consistency** section uses a **calendar heat map** on iOS and the member web surface (kept consistent). It replaced the earlier dot-plot / sessions-over-time chart.

- **Grid:** Sunday-start weeks from the member's first session through today; one small cell per day
- **Binary colouring:** wolf blue (`#1A5BA6`) = day with at least one session; separator/border grey = in-range day with no session; transparent = out of range. No intensity gradient (at most one session per day)
- **Empty state:** Short message when no sessions exist

Full layout tokens and platform mappings: `docs/design-system.md` (Training consistency calendar heat map).

---

### Phase 2 -- Local-First Sync, Coach and Owner Surfaces

**Scope:** Introduce optional sync to a central data store, registration and authentication for syncing members, coach and owner web surfaces, and expanded member capabilities.

**Key architectural addition:** Sync Manager utility + Sync Service Access + Central Data Store

**Confirmed phase 2 components:**

| Component | Description |
|---|---|
| Central Data Store | Cloud-hosted database. Sync target for opted-in members. Not a replacement for local store |
| Sync Manager | Manages sync state, registration, conflict resolution, offline queuing |
| Sync Service Access | Resource Access component handling data flow between local and central store |
| Member Profile Access | Identity, role, attendance data |
| Sensitive Data Access | Weight, injuries, health notes |
| Goal Data Access | Goal records and evaluation |
| Goal Management | Coach-set quarterly goals, member progress tracking |
| Insight Engine | Pattern detection and flag generation |
| Aggregation Service | Gym-wide views for the owner |
| Notification Manager | Flag and commentary delivery |
| Notification Service Access | Delivery mechanism abstraction |
| Notification Service | Push, email or other delivery infrastructure |
| Coach Surface | Web-based, sees syncing members only |
| Owner Surface | Web-based, full visibility of syncing members |
| Member Web Surface | Browser-based member experience -- covers Android and web users |
| Web Platform | Phase 2 platform addition |

**Phase 2 migration path:**
- Existing phase 1 members prompted to connect account on first phase 2 launch
- Connected sync (TeamUp) is the multi-device / phone-change path for opted-in members; export/import for local-only portability is phase 3 (#5 / #6)
- `gymId` added to all entities to keep multi-gym option open

---

### Phase 3 -- Intelligence and Integrations

**Scope:** AI-powered insights, HealthKit integration, TeamUp integration, and member data export/import.

| Item | Notes |
|---|---|
| LLM Service | Powers Insight Engine pattern detection |
| AI Model Access | Abstracts LLM capability from Insight Engine |
| HealthKit integration | Write gym sessions to Apple Health as HKWorkout. Read to follow (#4) |
| TeamUp integration | Broader TeamUp capabilities beyond identity/OAuth (#7) |
| Export / import | Member data portability — export JSON (#5), import previously exported data (#6) |

---

## 10. Key Design Decisions

| Decision | Rationale |
|---|---|
| Goals are coach-owned, not member-authored | Reflects current gym practice -- coaches set goals, members work towards them |
| Messaging between members and coaches is out of scope | Coaches and members interact in person. Digital messaging adds complexity without adding value |
| Session programme planning is out of scope | System is an intelligence tool, not a planning tool. Insights inform planning done elsewhere |
| Veterans group not specialised | Treated as members for now. Noted for future consideration |
| Exercise definitions bundled in phase 1 | Quarterly change frequency makes app updates acceptable. Avoids infrastructure cost in proof of concept phase |
| Phase 1 is members only, no coach or owner surface | Centralisation is a prerequisite for cross-member views. Phase 1 validates core individual use case before investing in infrastructure |
| Injury notes are free text | Structured forms would discourage logging. Low friction is more important than structured data at this stage |
| Local-first architecture | App must work offline. Members choose whether to sync. Device is always the source of truth |
| Registration is the sync decision | Members either identify themselves (sync on) or stay anonymous (local only). No separate settings toggle |
| Non-syncing members invisible to coaches | Privacy by design. Coaches and owner only see members who have consented to share data |
| App Store release deferred | Full App Store release deferred until phase 2 complete. TestFlight adequate for known gym community. Phase 2 tells a complete product story |
| Conditioning exercises deferred to phase 2 | Not on the PB board, members not motivated to log them. Relevant for coach session planning in phase 2 |
| PB minimum rep threshold removed | Coach decision. A PB is achieved if a higher weight is lifted regardless of reps. Simplifies bestWeightAndReps rule |
| gymId deferred but anticipated | Not built yet but will be added to all entities in phase 2 to keep multi-gym option open |
| Export / import deferred to phase 3 | Data portability (export JSON / import previously exported data) sits with HealthKit and broader TeamUp integration work — issues #5, #6, #7 (all phase-3). Not a phase 1/2 delivery path |
| Plank PB rule to confirm with coach | Currently heaviestWeight. May change to compound weight+time rule in phase 2 |

---

## 11. Open Questions and Future Considerations

- Veterans group -- may need specialised session types or goal structures in future
- Notification delivery mechanism -- push on iOS, to be determined for web
- LLM integration specifics -- model choice, prompting strategy, cost model
- Data privacy and regulatory requirements -- GDPR compliance for weight and injury data, to be addressed before phase 2
- Authentication mechanism for syncing members -- to be designed for phase 2
- Whether member and coach surfaces are one app or separate -- deferred to phase 2 build time
- TeamUp API capabilities -- review before designing Central Data Store member identity model
- Plank PB rule -- confirm with coach whether heaviestWeight is correct or should be compound weight+time
- Multi-gym -- gymId to be added to all entities in phase 2. Full multi-tenancy infrastructure deferred until a second gym is onboarded
- Conflict resolution strategy for sync -- what happens when data is edited on two devices before sync

---

## 12. GitHub Issues Register

**Point-in-time snapshot** (selected deferred / open items that affect design
phasing). **GitHub Issues is the live source of truth** — do not treat this
table as complete or current status.

| Issue | Title | Phase | Notes |
|---|---|---|---|
| #4 | HealthKit integration | Phase 3 | Deferred |
| #5 | Export member data as JSON | Phase 3 | Deferred (with #6 / #7) |
| #6 | Import previously exported data | Phase 3 | Deferred (with #5 / #7) |
| #7 | TeamUp integration | Phase 3 | Deferred — broader than identity/OAuth already shipped |
| #27 | Add exercises to previously logged sessions | Phase 2 | Deferred |

---

*This document is the authoritative design record for the Gym Performance System. All build decisions should trace back to the architecture and use cases captured here. When starting a new session, provide this document as context before proceeding.*

---

## 13. Phase 2 Technology Stack

**Confirmed during phase 2 scoping (June 2026).**

These technology choices slot into the architectural component slots already defined. They do not change the logical architecture -- they realise it.

| Architectural Slot | Technology | Rationale |
|---|---|---|
| Identity / Authentication (Access Control utility) | TeamUp OAuth | Every gym member already has a TeamUp account. No custom authentication, password storage, or registration database needed |
| Central Data Store (Resource) | Supabase (PostgreSQL) | Database, auto-generated API, real-time sync, row-level security, and hosting in one platform |
| Server-side business logic | TypeScript (Supabase Edge Functions) | Same language as web surfaces, strong AI tooling support |
| Coach Surface (Client) | React | Lovable generates natively |
| Owner Surface (Client) | React | Lovable generates natively |
| Member Web Surface (Client) | React + TanStack Start on Cloudflare Workers SSR (`gymperf-member-web`) | Lovable-assisted UI; deployed Worker seals Auth session in httpOnly cookie (`SESSION_SECRET`). Covers Android and web users |
| iOS Member Surface (Client) | Swift / SwiftData (unchanged) | Preserves local-first, offline-capable operation |

### TeamUp as the identity source

Every gym member already has a TeamUp account. TeamUp becomes the single source of truth for member identity:

- Member identity comes from TeamUp via OAuth -- the TeamUp customer ID is the member's identity in the system
- Coach and owner identity maps to TeamUp's Provider role
- Anonymous/local-only members map to TeamUp's Unregistered Customer concept
- The "Connect your account?" registration step becomes "Connect your TeamUp account"
- The app never handles TeamUp passwords -- OAuth bearer token only
- Attendance data may be available directly from TeamUp, connecting to consistency tracking
- TeamUp's `TeamUp-Provider-ID` header supports multi-location businesses -- effectively becoming gymId for multi-gym scenarios

**Dependency note:** This creates a dependency on TeamUp for identity. A future gym not using TeamUp would need an alternative identity path. Acceptable given current and near-term gyms all use TeamUp.

### Supabase responsibilities

- PostgreSQL database -- the Central Data Store
- Auto-generated REST and real-time APIs
- Row-level security -- enforces the sync privacy model (members see own data, coaches see all synced members, non-syncing members invisible)
- Hosting -- no servers to manage
- Edge Functions -- server-side business logic for web surfaces and owner aggregation

### Business logic in two implementations

The business logic exists in two runtime environments:
- **Swift on device** -- for local-first, offline operation (existing phase 1 implementation)
- **TypeScript server-side** -- for web surfaces and owner aggregation working with synced data

Both are validated against the same specifications and test scenarios documented in this design and the project specs. The specifications are the contract -- not either implementation. This is consistent with The Method: the business logic is conceptually identical, implemented for two runtime environments.

### Local-first preserved

The iOS app retains its Swift business logic and local SwiftData store. The only addition is the sync layer (Sync Manager + Sync Service Access) that pushes and pulls data to Supabase when a member has connected their TeamUp account. The app continues to function fully offline. The local store remains the source of truth on the device.

### Trade-offs accepted

- Vendor dependency on TeamUp (identity) and Supabase (data, sync)
- Business logic exists in two implementations -- mitigated by shared specs and tests
- Supabase costs scale with usage -- generous low tiers, small current scale
- Row-level security rules require careful design to enforce the sync privacy model


---

## 14. Phase 2 Use Case Capture

**Status as of June 2026 scoping session.**

| Surface | Status |
|---|---|
| Registration and Sync | Complete -- 15 use cases |
| Connected Member (Group 1 -- sync-independent of coach) | Complete -- 11 use cases |
| Connected Member (Group 2 -- coach-dependent) | Parked -- needs coach input |
| Coach Surface | Parked -- needs coach input |
| Owner Surface | Parked -- needs owner input |
| Administrator | Partial -- GDPR deletion defined, support tooling deferred to phase 3 |

### Phase 2 Stakeholders

| Stakeholder | Description |
|---|---|
| Anonymous members | iOS only. Local store only, not synced, invisible to coaches |
| Connected members | Synced via TeamUp, visible to coaches |
| Coaches | TeamUp providers. Member-facing operational web surface |
| Owner | TeamUp provider with full strategic access |
| Administrator | Developer/support. Raw Supabase access in phase 2. Dedicated Admin Surface deferred to phase 3. GDPR deletion is a defined requirement |
| TeamUp | External identity and membership system. Source of truth for member identity |
| Sync process | System actor managing local-to-central data flow |

### iOS vs Web Member Distinction

A foundational phase 2 distinction:

**iOS members:**
- Local-first, offline-capable
- Can be anonymous (local-only) or connected (synced)
- Connection is a deliberate choice (the registration step)

**Web members (primarily Android):**
- Connected by definition -- no local store
- Always authenticated via TeamUp
- Inherently connectivity-dependent
- The anonymous/local-only option does not apply -- it is an iOS-only capability

### Registration and Sync Use Cases

**Connection:**
1. A member connects their TeamUp account, enabling sync
2. A member skips connection and remains anonymous/local-only (iOS only)
3. A previously anonymous member connects later from settings
4. A connected iOS member disconnects: local tokens and connection flags are cleared; local training data and central/cloud data are both retained. Reconnecting (same or another device) restores sync access to the existing cloud history
5. A member requests deletion of their central data (GDPR right to erasure) — admin-executed, separate from disconnect
6. A web member signs out: the browser session ends (httpOnly cookie cleared); there is no local store on web, and central data is unchanged

**Syncing:**
7. A connected member's local data syncs to the central store
8. A connected member's data syncs down to a new device
9. A member logs data offline; the system syncs when connectivity returns
10. Local and central data merge using UUID identity, last-write-wins on conflict (by updatedAt)

**Migration:**
11. An existing phase 1 member connects for the first time; local history merges up to central

**Token management:**
12. A member's session token expires and is refreshed transparently
13. Token refresh fails; the member is prompted to reconnect

**Sync behaviour:**
14. Sync happens automatically in the background when connectivity allows
15. A member triggers a manual sync via a "sync now" action
16. A member views their sync status (last synced, syncing now, offline, error)

### Connected Member Use Cases -- Group 1

**Data protection and portability (iOS):**
1. A connected iOS member's data is automatically backed up to the central store
2. A connected iOS member restores their data on a new device by connecting
3. A connected iOS member's local and central data stay in sync

**Web access (all members, primarily Android):**
4. A member signs in to the web surface using TeamUp
5. A web member views their current PBs, progression, session history, and training consistency (calendar heat map on the Board, matching iOS)
6. A web member logs a training session in the browser
7. A web member records a manual PB in the browser
8. A web member edits or deletes their data in the browser
9. A web member's actions write directly to the central store

**Data control:**
10. A member requests deletion of their central data (GDPR) — administrator-executed erasure; not part of disconnect or sign-out
11. A connected iOS member disconnects: clears local tokens/connection flags only; local training data and central/cloud data are both retained. Reconnect (same or another device) restores everything
12. A web member signs out: ends the session only (no local data exists on web; central data unchanged)

### First Buildable Slice of Phase 2

Sync infrastructure plus member web access to own data. This delivers real member value (cloud backup, browser access, Android support) without requiring any coach use cases, and proves the entire sync infrastructure end to end -- de-risking everything that follows.

---

## 15. Business Logic Dual-Implementation Strategy

**Full web parity for Android members requires the member business logic to run server-side as well as on iOS.**

Because web members (primarily Android) have no local Swift app, the server must run PB evaluation, progression calculation, and all member business logic for them. This means the business logic exists in two implementations:

- **Swift on device** -- iOS members, offline-capable (existing phase 1 implementation)
- **TypeScript server-side** -- web members, runs in Supabase Edge Functions

### Divergence risk and mitigation

The risk: two implementations of the same rules drifting apart, so an iOS member and a web member could lift the same weight and get different PB results. This would destroy trust.

The mitigation: **shared, language-neutral test vectors.**

- Existing PB evaluation test scenarios are extracted into language-neutral JSON test vectors
- Each vector specifies inputs and expected result (e.g. currentPB, newSet, minimumReps, expectedResult)
- The Swift test suite loads and runs against these vectors
- The TypeScript test suite loads and runs against the SAME vectors
- Both must pass identically -- divergence is caught automatically
- The JSON vectors become the executable specification and single source of truth

### Why not a single shared implementation

Single-implementation approaches (Kotlin Multiplatform, Rust core with bindings) were considered and ruled out:

- **Kotlin Multiplatform** -- would require extracting business logic from the shipped Swift app into Kotlin, adds a third language, weaker AI tooling support, fiddly iOS integration
- **Rust core with WASM/bindings** -- steep learning curve, complex binding layer, massive overkill for simple comparison logic, weakest AI tooling support

The business logic is simple (a handful of comparisons that rarely change). The divergence risk is mild and well-bounded. Test vectors are proportionate to the actual risk. Single-implementation approaches would be a sledgehammer requiring skills deliberately not being invested in.

**Future consideration:** If the phase 3 Insight Engine grows into genuinely complex shared computation, a shared Rust core for that specific part could be reconsidered. Not warranted for phase 2 PB and progression logic.

### Early phase 2 activity

Extract existing Swift PB evaluation test scenarios into language-neutral JSON test vectors. This is a reformatting of existing work, not new thinking, and must happen before or alongside the TypeScript business logic implementation.


---

## 16. Multi-Gym Decision (Phase 2 Scoping)

**A second gym is a "maybe, not now" goal. Phase 2 keeps the door open without building multi-gym infrastructure.**

### Key realisation

A second gym is not just a data problem -- it is a configuration and branding problem:
- Different exercises, PB rules, and gym operations
- Different branding (Wolf identity is baked into icon, colours, launch screen, app name)
- Possibly different integrations (not every gym uses TeamUp)
- Possibly a separate App Store listing

The realistic multi-gym path is therefore one of:
- A separate branded app per gym, sharing codebase and backend
- A white-label configuration system (branding and exercises configured per deployment)
- A genuinely multi-tenant app with gym selection at login

Which is right is deferred to a dedicated design session when a second gym is real.

### What phase 2 does now (cheap, future-proofing only)

1. `gym_id` on every entity in the central store -- keeps every multi-gym path open at near-zero cost
2. Wolf's exercises bundled in the app -- preserves offline-first, works today
3. Central store exercises table seeded with Wolf's 19 exercises, same UUIDs, tagged with Wolf's gym_id

### What phase 2 explicitly defers

- Per-gym exercise configuration and sync
- Branding/white-label systems
- Multi-tenancy infrastructure
- Per-gym integration configuration

None of this is built until a second gym is a real, committed requirement, at which point it receives its own scoping session.

### Exercise definition strategy for phase 2 (single gym)

- App ships with Wolf's 19 exercises bundled (offline-first preserved for anonymous and connected members)
- Central store exercises table seeded with the same 19, identical UUIDs, tagged with Wolf's gym_id
- Member PBs sync up referencing exercise UUIDs that exist in both the bundle and the central store -- clean referential integrity
- When a second gym arrives, gym-specific exercise definitions and the mechanism to deliver them to connected members is designed then, not now


---

## 17. Authentication Design (Phase 2)

**Authentication is provided entirely by TeamUp OAuth. The system maintains no passwords and no separate coach list.**

### TeamUp request modes map to stakeholders

TeamUp's OAuth request modes correspond directly to the system's roles:

| TeamUp Mode | System Role | Access |
|---|---|---|
| Customer | Member | Own data only |
| Provider | Coach / Owner | All members in the gym (with customers or admin permission) |
| Unregistered Customer | Not used | No account yet -- not relevant |

Role is determined by TeamUp, not maintained separately. When a user authenticates, their TeamUp mode tells the system whether they are a member or staff.

### One OAuth flow for all users

- Members and coaches authenticate the same way -- a single TeamUp OAuth flow
- No separate admin login, no manually maintained coach list
- TeamUp itself enforces whether a user can act as a Provider, based on their staff status

### Dual role handled by surface

The owner (and any staff who also train) are both Provider and Customer in TeamUp. The system resolves this by surface, not by asking the user to choose:

| Surface | TeamUp Request Mode | Context |
|---|---|---|
| iOS member app | Customer | Person as member, own data |
| Member web surface | Customer | Person as member, own data |
| Coach web surface | Provider | Person as staff, all members |
| Owner web surface | Provider (admin) | Person as owner, full gym view |

The surface sets the `TeamUp-Request-Mode` header. The member app never requests Provider mode; the coach surface always does. The owner uses both surfaces with one TeamUp account, getting the right capability in each automatically. Their own training data is a normal member record, visible in the coach surface like any other member's.

### Security benefit

Because TeamUp decides whether to grant Provider mode based on actual staff status, a member cannot gain coach access simply by pointing at the coach surface -- TeamUp will not issue them a Provider-capable token. RLS in Supabase becomes a second enforcement layer on top of TeamUp's own role control, not the sole barrier.

### Multi-gym and background reporting

- `TeamUp-Provider-ID` header selects the gym for multi-location tokens -- maps to gym_id
- M2M tokens (Provider mode, admin permission) are available for background server-side reporting that does not involve a user login -- a candidate mechanism for the owner's gym-wide aggregation

### Configuration to confirm with the gym owner

- The three coaches are set up as staff/providers in TeamUp with customers or admin permission
- Regular members are customers
- This is a TeamUp configuration check, not a build task


---

## 18. TeamUp-to-Supabase Auth Mapping (Phase 2)

**The bridge between TeamUp identity and Supabase sessions is a token broker implemented as a Supabase Edge Function.**

### Why a token broker (Pattern A)

Supabase RLS works with Supabase JWTs and their claims, not TeamUp tokens. A broker translates one into the other. Chosen over Supabase custom OAuth provider (less control over the customer-ID-to-UUID mapping and dual-role handling) and over per-request Postgres verification (calls TeamUp on every request -- slow, fragile, rate-limited).

The broker is the single place that understands TeamUp. It owns:
- TeamUp token verification
- The TeamUp-customer-ID to member-UUID mapping
- Create-or-adopt of the member record
- Issuing a member session (`app_role: member`)
- Establishing a Supabase Auth session whose JWT carries RLS claims (`member_id`, `gym_id`, `app_role`)

### The two identities and how they relate

| Identity | Role | Stability |
|---|---|---|
| Member UUID | Canonical identity in the data model. Primary key on members and FK on all member data | Stable once established. The per-install UUID becomes this |
| TeamUp customer ID | The cross-device anchor. The same person has the same TeamUp ID on every device | Stable across devices, owned by TeamUp |

The member UUID is the identity *within* the data model. The TeamUp customer ID is the identity *across devices*. The broker reconciles them at connection time.

### On-device identity vs member state (known divergence)

The original local schema treated `UserIdentity` as a SwiftData entity behind the Access Control interface. That store was never wired: phase 1 Access Control returned an ephemeral identity, and issue #16 made **UserDefaults** (`memberUUID` / display name via AccessControl) the live identity store on member devices. Access Control's identity surface is kept as shipped.

`UserIdentityModel` remains in the SwiftData schema. As of the #28 storage step it holds **member state** that must sync (staleness settings, with `updatedAt` / `syncedAt` for dirty push and LWW pull) — machinery UserDefaults does not have. Product code resolves that state only through `MemberState` (`src/utilities/member-state/`), which keys the SwiftData row on the UserDefaults member UUID and returns design defaults (staleness OFF) when no row exists. Sync may still read/write the model for push/pull; derivation and UI must not fetch it ad hoc or go through AccessControl for settings.

This is a deliberate bound on drift, not a full reconciliation of the original design. Re-unifying identity onto SwiftData behind Access Control remains possible later but is out of scope while #16 remediations are in the field.

PB derivation completeness (real device): see **Personal bests — derived model (#28, built)** in the phase 1 schema section above. The comparison against a populated device container confirmed sets + manuals as the complete workout record for derivation.

### Backend-driven TeamUp OAuth (broker owns the handshake)

OAuth is driven by the token broker Edge Function, not by the client holding TeamUp tokens long-term:

1. Browser (or app) hits the broker's authorize route (`?oauth=authorize`) with `deviceMemberId`, `surface`, and optional `returnUrl`
2. Broker starts authorization-code + PKCE against TeamUp, redirects the user to TeamUp
3. TeamUp redirects to the broker callback; the broker exchanges the code server-side, verifies identity, runs create-or-adopt, and establishes a Supabase Auth session (ES256 JWT with `member_id`, `gym_id`, `app_role` via the custom access token hook)
4. Broker redirects back to an allowlisted `returnUrl` with a one-time `code`, or returns JSON when no allowlisted return URL applies. The code is single-use, lasts two minutes, and is bound to the device member id. The app or member site redeems it for the session. TeamUp tokens and the Supabase session stay off the redirect URL. Surfaces then hold the session differently:
   - **iOS** stores the session tokens in the Keychain (not in the clear on disk as app preference strings)
   - **Member web** (Cloudflare Workers SSR) seals the tokens into an httpOnly cookie (`SESSION_SECRET`); the browser does not hold the JWT in the clear. The client obtains a short-lived access token for API calls via `GET /api/auth/session`; sign-out clears the cookie via `POST /api/auth/signout`

**Production signing and secrets:** Prod OAuth uses Supabase Auth ES256 sessions. `JWT_SIGNING_SECRET` is local/stub-only (HS256 mint when TeamUp OAuth env vars are unset) and is removed from deployed secrets. OAuth `state` HMAC uses a dedicated `OAUTH_STATE_SECRET` (must not be the project JWT secret). GitHub issue [#17](https://github.com/bowlax/gym-performance-system/issues/17) (HS256 → Auth-session ES256) closed 21 Jul 2026.

A stub POST path (`teamupToken: "stub-token"`) remains for local/dev testing without TeamUp OAuth env vars. When those vars are set, every POST is rejected: a client-supplied TeamUp bearer is not an identity. Operational detail (env vars, curl, path selection): `supabase/README.md`.

### Connection flow (create-or-adopt)

1. Member taps "Connect your TeamUp account" and completes the broker-driven TeamUp OAuth flow above (or the stub mint path in development)
2. Broker receives the verified TeamUp identity and the device's local member UUID. The surface is `ios` or `memberWeb`.
3. Broker looks up members by (gym_id, teamup_customer_id):
   - **No existing record** → CREATE a members row using the device's local UUID as primary key, storing the TeamUp customer ID. The local UUID becomes canonical
   - **Existing record** → ADOPT it. Return the existing member UUID. The device adopts this UUID going forward (second-device or returning-member case)
4. Broker establishes a Supabase Auth session whose JWT carries claims: `member_id` (canonical UUID), `gym_id`, `app_role: member`, and PostgREST `role: "authenticated"`
5. App uses that session JWT for sync and API requests; RLS reads `member_id`, `gym_id`, and `app_role`
6. App syncs under the canonical member identity (see section 20)

### JWT claims (PostgREST vs app role)

PostgREST uses the JWT `role` claim as the Postgres session role (`authenticated`, `anon`, or `service_role`). That claim cannot carry the product role.

| Claim | Value | Purpose |
|---|---|---|
| `role` | `authenticated` | PostgREST / Postgres role |
| `app_role` | `member` \| `coach` \| `owner` | RLS and product access |
| `member_id` | canonical member UUID | Member-scoped RLS |
| `gym_id` | gym UUID | Gym tenancy in RLS |

### Second-device reconciliation

When a member connects on a second device:
- The second device has its own different local UUID
- But the same TeamUp customer ID
- The broker finds the existing members row by TeamUp customer ID and returns the FIRST device's UUID
- The second device adopts that UUID -- its local data is re-tagged to the canonical UUID before/during sync (same mechanism as the phase 1 legacy-ID migration)
- Both devices now operate under one canonical member UUID; data converges via pull-merge-push (section 20)

This is why the member record is create-or-adopt, not always-create. TeamUp customer ID is the stable anchor that prevents a member fragmenting into multiple identities across devices.

### Role assignment

The broker's only surfaces are the iOS app and the member website. Both receive `app_role: member`. `coachWeb` and `ownerWeb` are rejected. The owner session is stored on the owner API and is not minted here. RLS still understands `coach` and `owner` for that separately provisioned session.

### What RLS then enforces

The Supabase JWT carries `member_id`, `gym_id`, and `app_role`. RLS policies use these:
- Every query scoped to the JWT's `gym_id`
- `app_role` = member → rows where `member_id` matches the JWT
- `app_role` = coach/owner → all member rows within `gym_id`
- Soft-deleted rows excluded from normal reads
- GDPR hard-delete is a privileged operation not exposed to member or coach roles

### Gym kiosk (separate repository)

Gym kiosk logging is a web app, used in the browser, that lives in a separate repository, [bowlax/gym-performance-kiosk](https://github.com/bowlax/gym-performance-kiosk). It reuses this Supabase project, member identity, and `teamup_email` / `teamup_roster_id`, through `kiosk_pending_sessions` and `commit_kiosk_pending`. Full design: that repo's `docs/kiosk-logging-requirements.md`.

If `teamup_email`, `teamup_roster_id`, or the `members` table shape changes here, check the kiosk repo. Nothing links the two repositories automatically.


---

## 19. Row-Level Security Policies (Phase 2)

**RLS enforces the privacy model at the database level, reading claims from the Supabase JWT minted by the token broker.**

### Claims available to policies

Policies read via `auth.jwt()`:

- `member_id` — canonical member UUID
- `gym_id` — gym UUID
- `app_role` — `member` \| `coach` \| `owner` (not the PostgREST `role` claim, which remains `authenticated`)

Policy SQL is in `docs/supabase-schema-rls.md` and the migrations.

### Access model

| App role (`app_role`) | Read | Write |
|---|---|---|
| Member | Own rows only (member_id matches claim), within gym_id | Own performance data (sessions, entries, sets, PBs) |
| Coach | All member rows within gym_id | No writes to member performance data in phase 2. Coach features (commentary, goals) added later |
| Owner | All member rows within gym_id | Member and coach management (later). No edits to member performance data |
| Administrator | Privileged Supabase access | GDPR hard-delete via privileged path only |

### Deletion model

Two distinct actions, deliberately separated:

- **Disconnect (iOS) / sign-out (web):** the common, reversible action. **Not** a delete.
  - **iOS disconnect** clears local session tokens and connection flags only. Local training data **and** central/cloud data are both **retained**. Reconnecting (same device or another) restores sync access to the existing cloud history — nothing was wiped by disconnect.
  - **Web sign-out** ends the browser session (clears the httpOnly auth cookie). There is no local store on web; central data is unchanged.
- **GDPR hard-erasure (administrator-executed on request):** rare, irreversible. **Not** part of disconnect or sign-out. NOT exposed to member or coach roles in RLS. Member requests it; administrator actions it via privileged access within the GDPR response period. Handled across both local and central stores together, with a record that the request was made and fulfilled. Soft-delete (`deleted_at`) may be used in sync/propagation of ordinary row removals; it is not what disconnect does to a member's cloud history.

Rationale: hard-delete is irreversible and destructive; executing it administrator-side prevents catastrophic accidental taps, allows identity confirmation, handles local and central together, and preserves proof the request was honoured. GDPR does not require instant self-service erasure, only that valid requests are honoured within a reasonable period.

### Privacy policy dependency

The published privacy policy and landing FAQ already describe disconnect (iOS) and sign-out (web) in line with the behaviour above: disconnect/sign-out stop the session/sync on that surface without deleting retained local or central training data; full erasure is a separate request path.

Keep the policy aligned when behaviour changes. In particular it must continue to state clearly:
- Disconnect / sign-out do **not** delete central data
- Request-based full erasure and the response period (administrator-executed)
- The contact route for erasure requests (administrator, since Admin Surface is deferred to phase 3)
- What data is held centrally versus local-only (anonymous members have no central data)

Engineering entry points: `docs/member-disconnect-signout.md`.

### Coaches read-only on performance data

A member's training data is theirs. Coaches observe (and later comment via dedicated coach features), but never edit a member's logged sessions or PBs. This keeps the trust model clean and is enforced in RLS by granting coaches select but not insert/update/delete on member performance tables.


---

## 20. Sync Manager Design (Phase 2)

**The Sync Manager keeps the local-first promise: the device is always the source of truth, and sync is an additive layer for connected members.**

**Build status:** First-connect push and the full pull-merge-push cycle are **built** and live-validated against the cloud with **real TeamUp OAuth** and Supabase Auth-session JWTs (ES256). Local/dev may still use the stub broker when OAuth env vars are unset. See `docs/ios-sync-first-connect.md` and `docs/ios-sync-pull-merge-push.md`.

### Responsibilities

- Connection state (anonymous, connected, disconnected)
- Background sync scheduling plus manual "sync now"
- Offline behaviour (local writes always succeed; sync catches up later)
- Merge and conflict resolution
- Token lifecycle (via the token broker)
- Sync status reporting to the UI
- Triggering privileged operations (GDPR) via the service-role path

### Change tracking: last-pull marker + per-record dirty push

Pull and push use different change signals:

**Pull — cloud-authoritative last-pull marker**

- Each device stores, per member, the high-water mark of cloud `synced_at` from the last successful pull (`SyncLastPullMarker`)
- Pull queries rows where cloud `synced_at` is later than that marker (`synced_at > marker`)
- First pull (no marker yet): rows with `synced_at` not null
- The marker advances only after a fully successful pull-and-merge. Partial failure does not advance it; a re-run re-pulls and merge is idempotent

**Push — per-record dirty criterion**

- A local record is dirty when `synced_at` is null **or** device-set `updated_at` is later than local `synced_at`
- Dirty rows are pushed in FK order with parent filtering (sessions → exercise_entries → sets → personal_bests), via idempotent UUID-keyed upserts
- On successful upsert of a batch, local `synced_at` is set so those rows are not re-pushed unless edited again

A change queue / outbox was considered and judged unnecessary at this scale.

### Sync order: pull, merge, push

1. PULL remote records with cloud `synced_at` newer than the last-pull marker
2. MERGE them into the local store using UUID identity and last-write-wins on device-set `updated_at`
3. PUSH local dirty records (as above)
4. Advance the last-pull marker only on successful pull-and-merge (independent of push completion; unpushed local dirtiness remains for the next cycle)

Pull-first resolves conflicts locally before sending the device's version up, keeping the central store clean.

### Conflict resolution: last-write-wins

- Identity by UUID (same record has same UUID on every device)
- When a record exists on both sides, the version with the later device-set `updated_at` wins; the other is overwritten
- Genuine conflicts are rare (a single member editing their own data), making last-write-wins predictable and acceptable

### Marker discipline (merge → push)

After merge:

| Outcome | Local `synced_at` |
|---|---|
| Inserted from cloud, or cloud won LWW | Marked synced (matches cloud) — **not** re-pushed |
| Local won LWW | Unchanged (stays dirty if never pushed or edited after last sync) — push sends it |

Soft-deleted cloud rows (`deleted_at` set) are normal LWW updates; if cloud wins, local `deletedAt` is set and the row is marked synced.

### Timestamps: device-set `updated_at` (accepted trade-off)

`updated_at` is set by the device, not the server. This is a deliberate simplification for LWW.
- Risk: only material when the same record is edited on two devices with meaningfully skewed clocks before syncing - rare for a single member's own data
- Mitigation path: if it ever becomes a problem, move to server-set timestamps (Supabase stamping `updated_at` on write). This is a contained future change requiring no redesign
- Recorded as a conscious decision, not an oversight

Cloud `synced_at` is written on device push and used as the pull high-water mark (cloud-authoritative for "what this device has seen from the cloud"), separate from LWW.

### Multi-device (normal case)

Identity reconciliation is broker create-or-adopt (section 18). Data reconciliation is pull-merge-push under the canonical member UUID. A second device that adopts an existing member re-tags local rows to that UUID, then runs the normal cycle.

### Edge cases

- **Interrupted sync:** a failed pull does not advance the last-pull marker; a failed push leaves unmarked (or still-dirty) local rows unmarked. The next cycle retries. Merge by UUID + LWW is safe to repeat. Nothing is lost for the normal path
- **First sync after connecting:** after broker auth, connect retags local rows when the device adopted a canonical member id, then runs the same **PULL → MERGE → PUSH** cycle as ongoing sync (`ConnectFlowService.syncAfterConnect` → `SyncManager.runFullSyncCycle`). On a brand-new cloud member the pull is typically empty and the push uploads the device's existing local history (heaviest one-time upload). Success is reported only when both pull and push complete — not push-only
- **Anonymous-local-then-adopt:** a device with pre-existing **anonymous** local data connects and the broker **adopts** an existing cloud member that **already has cloud data**. Resolution: **discard-cloud-wins** — after a clear informed warning framed as a choice at connect, the local anonymous data is discarded and the device is populated from the cloud (clear local + pull). No re-parenting or de-duplication of two histories. Triggers only when the adopted member already has cloud data. Implemented as #33.

### Offline behaviour

- All local writes always succeed immediately against the local store, connected or not
- If connected but offline, changes accumulate locally (identified by the dirty criterion) and sync when connectivity returns
- The app is fully functional offline at all times; sync never blocks a local action

### Sync status reporting

The Sync Manager exposes status to the UI: last synced time, syncing now, offline, and error states. Members see whether their data is backed up, which matters for trust during the period they are deciding whether to rely on sync.

### Architectural placement

- **Sync Manager** (utility) owns the orchestration, state, scheduling, and conflict rules
- **Sync Service Access** (Resource Access) handles the actual data transfer between the local store and Supabase
- Business Logic and the Member Surface are unaffected; they read and write the local store as before. Sync happens beneath them
