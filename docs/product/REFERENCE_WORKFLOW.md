# RiskWeft: reference workflow

Status: frozen C01 specification. Engine execution is pending. C01 verifies metadata and fixtures, not domain runtime, durability, market validation or release readiness.

## Scope

The repository-owned synthetic model represents an external client calling an example API and a service-owned data store. The local browser is the default execution profile; no paid account, external provider, real customer data, network traffic or secret is needed. The optional Laravel API is preserved but is not the reference authority. The current web source performs a bounded, in-memory JSON field preview only. Its successful import preview is not domain acceptance.

The fixture format is a C01 descriptive contract, not the final C04 wire schema. Stable identifiers are project-scoped; revisions are immutable snapshots. Components have owners and optional boundary membership; flows reference component IDs; boundaries group component IDs. A finding links a rule ID and version, revision, flow, facts and mitigation. Review history is retained even when a later revision removes an active finding. Layout is a projection, not an input to semantic identity. The rule-pack digest and export digest are future computed values, not fabricated hashes.

## Reference sequence

| Step | Observable expected result | Rejection boundary |
|---|---|---|
| Open the synthetic model | Load the repository-owned model without uploading data. | Reject invalid model without replacing accepted state. |
| Add trust boundary | Group API and store in the service boundary while retaining stable IDs. | Reject unknown boundary member. |
| Evaluate twice | Evaluate identical model and rule pack twice; compare semantic digests and findings. | Reject unsupported rule version without publishing results. |
| Inspect and review explained threat | Inspect matched facts, rule, revision and mitigation; save synthetic review. | Reject unknown finding or revision. |
| Edit authentication on flow | Change only flow-request authentication and create a revision. | Reject stale base revision. |
| Compare revisions | Show the semantic authentication change and removed finding, not layout differences. | Reject comparison across unrelated projects. |
| Export portable bundle | Export model, rules, revisions, review and diff with an integrity digest. | Do not emit a successful bundle on serialization failure. |
| Import in clean browser | Import into an isolated clean browser; compare identity, review, diff and digest. | Reject unsupported or corrupted bundle without replacing accepted state. |
| Restart and restore | Restart, read persisted state, restore export and compare history and integrity. | Rejected writes or corrupted restores preserve the last valid state. |

The synthetic rule RW-REF-SPOOF-001 matches an unauthenticated crossing into a process. After adding boundary-service around api and store, only flow-request crosses it. The expected finding retains rule/revision/facts; changing authentication to verified-client removes that active finding, but not its review history. Re-evaluating identical inputs must produce identical semantic digests and findings. Export/import and restart/restore must preserve revisions, review, diff and integrity. The exact expected structures are in expected.json. Invalid cases describe mutations and expected error codes, not observed engine behavior.

## Invariants and limits

- Canvas is a projection.
- Stable IDs and semantic normalization.
- Threats retain matched facts and revision provenance.
- Target bounds from product/project.json: 200 components, 500 flows, 10 MiB import, 5 second rule deadline. These are targets, not C01 performance measurements.
- Invalid inputs, stale writes and failed restores must not replace accepted state.
- The source and fixtures are Apache-2.0, authored for this repository, wholly synthetic.

## Verification

Run `npm run validate:plan`, `node scripts/verify-reference.mjs` and `node --test tests/web/reference-contract.test.mjs`. The validator checks the version, required steps, expected outcomes, IDs, references, provenance, bounded fixture paths and explicit non-execution marker without loading any engine. The web CI runs the regression file through npm test.

Machine contract: tests/scenarios/clone-to-value.json. Fixtures: tests/fixtures/riskweft/C01/. C04 freezes typed runtime contracts; C30 must actually run the full workflow from a clean source clone, including restart and restore. C40 must prove installation of the published artifact. C01 neither enables the engine nor changes those gates.
