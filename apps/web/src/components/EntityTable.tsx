import type {ReactNode} from 'react';
export type EntityRow={id:string;cells:ReactNode[]};
type Props={label:string;caption:string;columns:string[];rows:EntityRow[];selected:string;onSelect:(id:string)=>void;entity:string};
export function EntityTable({label,caption,columns,rows,selected,onSelect,entity}:Props){
  return <div className="editor-table entity-table" tabIndex={0} role="region" aria-label={label}>
    <table><caption>{caption}</caption><thead><tr><th scope="col">ID</th>{columns.map(column=><th key={column} scope="col">{column}</th>)}<th scope="col">Edit</th></tr></thead>
      <tbody>{rows.length===0?<tr><td colSpan={columns.length+2}>No entries.</td></tr>:rows.map(row=><tr key={row.id} className={selected===row.id?'entity-selected':undefined}>
        <th scope="row">{row.id}</th>{row.cells.map((cell,index)=><td key={index}>{cell}</td>)}
        <td><button type="button" aria-label={'Edit '+entity+' '+row.id} aria-pressed={selected===row.id} onClick={()=>onSelect(row.id)} onKeyDown={event=>{if(event.key==='F2'){event.preventDefault();onSelect(row.id);}}} aria-keyshortcuts="F2">Edit</button></td>
      </tr>)}</tbody>
    </table>
  </div>;
}
