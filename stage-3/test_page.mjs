import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const html=fs.readFileSync(new URL("./index.html",import.meta.url),"utf8");
class Element{
 children=[];
 attrs={};
 events={};
 value="";
 append(...kids){this.children.push(...kids);}
 replaceChildren(...kids){this.children=kids;}
 setAttribute(k,v){this.attrs[k]=v;}
 addEventListener(k,fn){this.events[k]=fn;}
}
const items=Object.fromEntries([...html.matchAll(/ id="([^"]+)"/g)].map(m=>[m[1],new Element()]));
items.probe.value="162541|162542";
const script=html.match(/<script>([\s\S]+)<\/script>/)[1];
const document={getElementById:key=>items[key],createElement:()=>new Element()};
const result=vm.runInNewContext(script+"\n[edits.length,rules.length];",{document},{timeout:500});
assert.deepEqual([...result],[39,4]);
assert.equal(items.samples.children.length,32);
const answers=()=>items.rules.children.map(el=>el.children[1].textContent);
assert.deepEqual(answers(),Array(4).fill("16254116254"));
items.synthetic.events.click();
assert.deepEqual(answers(),["∅ empty","3","A3","A"]);
assert.equal(items.synthetic.attrs["aria-pressed"],"true");
items.probe.value="1083|162539";
items.probe.events.input();
assert.deepEqual(answers(),Array(4).fill("108316253"));
items.bench.events.click();
assert.equal(items.bench.attrs["aria-pressed"],"true");
console.log("32 examples, 39 edit operations and four learned rules. Bench, probe and custom input passed.");
assert.equal(items.dog.textContent,"Q685795");
items.later.events.click();
assert.equal(items.dog.textContent,"Q144");
assert.equal(items.deer.textContent,"Q685795");
assert.match(items.diff.textContent,/4 of 4/);
items.split.events.click();
assert.match(items.groups.children.at(-1).textContent,/Unresolved/);
items.pooled.events.click();
assert.match(items.groups.children.at(-1).textContent,/Candidate/);
