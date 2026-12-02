import type {Threat} from '../../../../packages/domain/src/threats.ts';
export function ThreatInspector({threat}:{threat:Threat}){
  return <section aria-label="Threat evidence inspector" data-testid="threat-inspector" className="threat-inspector">
    <h4>Verifiable threat evidence</h4>
    <dl><dt>Revision</dt><dd>{threat.revision_id}</dd><dt>Semantic digest</dt><dd><code>{threat.semantic_hash.digest}</code></dd><dt>Rule</dt><dd>{threat.rule_id} v{threat.rule_version}</dd><dt>Rule pack</dt><dd>{threat.pack_id} v{threat.pack_version} · <code>{threat.pack_digest}</code></dd><dt>Evaluation digest</dt><dd><code>{threat.evaluation_digest}</code></dd><dt>Evidence digest</dt><dd><code data-testid="threat-evidence-digest">{threat.evidence_hash.digest}</code></dd></dl>
    <h4>Architecture facts</h4><div className="threat-facts" tabIndex={0} role="region" aria-label="Architecture facts table"><table><caption>Declared and derived model facts for this threat</caption><thead><tr><th scope="col">Subject</th><th scope="col">Field</th><th scope="col">State</th><th scope="col">Value</th></tr></thead><tbody>{threat.facts.map(f=><tr key={f.subject+':'+f.field} data-testid="threat-fact" data-subject={f.subject} data-field={f.field}><td>{f.subject} · {f.entity_id??'outside boundary'}</td><th scope="row">{f.field}</th><td>{f.state}</td><td>{f.state==='missing'?'Not recorded':f.state==='not-applicable'?'Not applicable':f.value===null?'null':String(f.value)}</td></tr>)}</tbody></table></div>
    <h4>Rule predicate evidence</h4><ul>{threat.predicates.map((p,i)=><li key={i}>{p.field} · {p.condition.op}{'value' in p.condition?' '+JSON.stringify(p.condition.value):''} · observed {p.present?JSON.stringify(p.actual):'absent'} · {p.matched?'matched':'not matched'}</li>)}</ul>
    <h4>Assumptions and limitations</h4><ul>{threat.assumptions.map(a=><li key={a}>{a}</li>)}</ul>
    <h4>Mitigation details</h4><p>{threat.mitigation.description}</p><p>Suggested only · implementation not verified.</p><p>Mitigation ID: <code data-testid="mitigation-id">{threat.mitigation.id}</code></p>
  </section>;
}
