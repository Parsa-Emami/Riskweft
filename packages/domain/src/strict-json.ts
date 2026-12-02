export class JsonInputError extends Error {
  constructor(readonlyCode:string){super(readonlyCode);this.code=readonlyCode;}
  readonly code:string;
}
export function parseStrictJson(text:string):unknown{
  let i=0;
  const fail=(code='INVALID_JSON'):never=>{throw new JsonInputError(code);};
  const ws=()=>{while(i<text.length&&(' \t\r\n'.includes(text[i])))i++;};
  const string=():string=>{
    const start=i++;
    while(i<text.length){
      const c=text[i++];
      if(c==='"'){try{return JSON.parse(text.slice(start,i));}catch{return fail();}}
      if(c==='\\'){if(i>=text.length)return fail();i++;}
    }
    return fail();
  };
  const atom=/(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/y;
  function value(depth:number):void{
    if(depth>16)fail('JSON_DEPTH_EXCEEDED');
    ws();const c=text[i];
    if(c==='"'){string();return;}
    if(c==='{'||c==='['){
      const object=c==='{',end=object?'}':']',keys=new Set<string>();i++;ws();
      if(text[i]===end){i++;return;}
      for(;;){
        ws();
        if(object){
          if(text[i]!=='"')fail();
          const key=string();
          if(['__proto__','constructor','prototype'].includes(key))fail('UNSAFE_KEY');
          if(keys.has(key))fail('DUPLICATE_KEY');
          keys.add(key);ws();if(text[i++]!==':')fail();
        }
        value(depth+1);ws();
        if(text[i]===end){i++;return;}
        if(text[i++]!==',')fail();
      }
    }
    atom.lastIndex=i;const match=atom.exec(text);if(!match)fail();i=atom.lastIndex;
  }
  value(0);ws();if(i!==text.length)fail();
  try{return JSON.parse(text);}catch{return fail();}
}
