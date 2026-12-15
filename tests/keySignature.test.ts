import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {unzipSync,zipSync,strToU8,strFromU8} from "fflate"
import {archivedKey,readScore} from "../apps/api/src/features/library/importer"
import {demo,pitch,tuned} from "@utantill/core/music"
import {cMajor,keyAt,writtenStaff,keys,keyName,notation,signatureSteps} from "@utantill/core/keySignature"

test("opening MusicXML key is available on import and when restoring an archive",()=>{
 const file="Evening Bells.musicxml"
 const raw=unzipSync(readFileSync("apps/web/public/example-choir.zip"))[file]
 assert.deepEqual(readScore(file,raw).key,cMajor)
 for(const key of [{fifths:-4,mode:"major"},{fifths:0,mode:"minor"}]){
   const xml=strToU8(strFromU8(raw).replace("<attributes>",`<attributes><key><fifths>${key.fifths}</fifths><mode>${key.mode}</mode></key>`))
   assert.deepEqual(readScore(file,xml).key,key)
   assert.deepEqual(archivedKey(zipSync({[file]:xml})),key)
 }
})
test("major and minor signatures place accidentals on the correct clef",()=>{
 assert.equal(new Set(keys.map(keyName)).size,30)
 assert.equal(keyName({mode:"major",fifths:-4}),"A♭ major")
 assert.equal(keyName({mode:"minor",fifths:0}),"A minor")
 assert.deepEqual(signatureSteps(-4,false),[4,7,3,6])
 assert.deepEqual(signatureSteps(-4,true),[2,5,1,4])
 assert.deepEqual(signatureSteps(3,false),[8,5,9])
})
test("accidentals are local to a staff, octave and measure, including chord tones",()=>{
 const b={...demo.tracks[0][0],...pitch("B4")}
 const bb={...b,midi:70,name:"B♭4"}
 const {staff}=notation({mode:"major",fifths:-1})
 assert.deepEqual(staff([bb,b,b,{...b,...pitch("B3")},bb,b,{...bb,bar:1}]).map(n=>n.accidental),["","♮","","♮","♭","♮",""])
 assert.equal(staff([bb])[0].accidental,"")
 assert.equal(staff([{...b,...pitch("E4"),extra:[b]}])[0].extra[0].accidental,"♮")
 assert.deepEqual(notation(cMajor).staff([bb,bb,b]).map(n=>n.accidental),["♭","","♮"])
})
test("respelling a note can cross octave boundaries without changing its tuning",()=>{
 const n={...demo.tracks[0][0],...pitch("F4"),name:"F♯4",midi:66,cents:-14}
 const spell=(fifths:number)=>notation({mode:"major",fifths}).spell
 assert.equal(spell(-5)(n).name,"G♭4")
 assert.equal(spell(7)(pitch("C4")).name,"B♯3")
 assert.equal(spell(-7)(pitch("B3")).name,"C♭4")
 assert.equal(tuned(n),65.86)
 assert.equal(n.name,"F♯4")
})

test("a later MusicXML key changes spelling from that bar without changing earlier pitches", () => {
  const file = "Evening Bells.musicxml";
  const raw = unzipSync(readFileSync("apps/web/public/example-choir.zip"))[file];
  const xml = strFromU8(raw).replace('<measure number="2">',
    '<measure number="2"><attributes><key><fifths>1</fifths></key></attributes>');
  const song = readScore(file, strToU8(xml));
  assert.deepEqual(keyAt(song, 0), cMajor);
  assert.equal(keyName(keyAt(song, 1)), "G major");
  const f = {...song.tracks[0][0], ...pitch("F4")};
  const track = [f, {...f, bar:1}, {...f, bar:1}];
  assert.deepEqual(writtenStaff(song,track).map(s=>s.accidental), ["","♮",""]);
  assert.equal(track[1].midi,65);
});
