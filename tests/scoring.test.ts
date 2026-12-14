import test from "node:test"
import assert from "node:assert/strict"
import {since,scoringReport} from "../apps/api/src/features/practice/scoring"
import {Practice} from "../apps/web/src/features/practice/engine"
import {demo} from "@utantill/core/music"
import {averageRoll,suggestions,totals} from "../apps/web/src/features/scoring/pitchSummary"
import {accuracy,bias,deviation,type Take} from "@utantill/core/take"

function recording(cents:number[],part="Soprano",song=demo.id){
 const take:Take={recorded:true,segments:[{beat:0,bpm:60,at:0,duration:cents.length}],
 score:{id:song,title:demo.title,revision:1,track:demo.tracks[part==="Alto"?1:0],boundaries:demo.boundaries},
 frames:cents.flatMap((c,i)=>[0.1,0.14,0.18,0.22].map(t=>[i+t,c] as [number,number]))}
 return {part,take,id:1,played:new Date().toISOString(),seconds:cents.length,accuracy:null}
}

test("time filters use elapsed hours across midnight and daylight saving changes",()=>{
 const now=Date.parse("2026-03-09T02:15:00Z")
 assert.equal(since("all",now),undefined)
 assert.equal(since("7d",now),"2026-03-02T02:15:00.000Z")
 assert.equal(since("24h",now),"2026-03-08T02:15:00.000Z")
})
test("listening and mic-only practice do not save, a captured clip does",()=>{
 let saved=0
 const e=new Practice(({take},clip)=>{assert.ok(clip);assert.ok(take.recorded);saved++})
 e.context={sampleRate:44100} as AudioContext
 e.seconds=1
 e.finish()
 e.seconds=1
 e.take.frames=[[.1,2]]
 e.finish()
 assert.equal(saved,0)
 e.seconds=1
 e.recorder.sections=[{origin:0,at:0,blocks:[{start:0,data:new Float32Array([0.5])}]}]
 assert.ok(e.canSave)
 e.finish()
 e.finish()
 assert.equal(saved,1)
})
test("old listens are excluded, unpitched recordings remain available and silent frames carry no weight",()=>{
 const {result,add}=scoringReport()
 const listen=recording([45])
 listen.take.recorded=false
 add(listen)
 add({...listen,take:null})
 const quiet=recording([0])
 quiet.take.frames=[]
 add(quiet)
 add(recording([20,-40,10]))
 assert.equal(result.recordings.length,2)
 assert.equal(result.recordings[0].accuracy,null)
 const t=totals(result.groups)
 assert.equal(t.heard,12)
 assert.equal(bias(t),-3)
 assert.equal(accuracy(t),77)
 assert.equal(deviation(t),23)
 assert.equal(t.flat,4)
 assert.equal(t.sharp,4)
})
test("combine the same note across takes, separating parts and songs and preserving opposing misses",()=>{
 const {result,add}=scoringReport()
 add(recording([30,25,0,4,-40]))
 add(recording([-30,25,0,4,-40]))
 add(recording([30],"Alto"))
 add(recording([-20],"Soprano","another"))
 assert.equal(result.groups.length,3)
 const group=result.groups[0]
 const picks=suggestions([group])
 assert.equal(picks.length,2)
 assert.equal(picks[0].direction,"flat")
 assert.equal(picks[0].note.bar,1)
 assert.equal(picks[1].direction,"variable")
 assert.equal(picks[1].offset,0)
 assert.equal(picks[1].distance,30)
 assert.equal(picks[1].misses,2)
 assert.equal(averageRoll(group).targets[0].midi,64)
 assert.equal(suggestions([result.groups[1]])[0].direction,"sharp")
})
test("tempo changes, jumps and repeats map to the original note and count as one take",()=>{
 const {result,add}=scoringReport()
 const r=recording([40,40,40])
 r.take.segments=[{at:0,beat:4,bpm:120,duration:1},{at:1,beat:4,bpm:60,duration:2}]
 add(r)
 const group=result.groups[0]
 assert.equal(group.notes[0].score.heard,0)
 assert.equal(group.notes[4].attempts,1)
 assert.equal(group.notes[4].score.heard,8)
 assert.equal(group.notes[5].score.heard,4)
 assert.equal(suggestions([group]).length,1)
})
test("recurring misses rank above a one-off and very short observations are skipped",()=>{
 const {result,add}=scoringReport()
 for(let i=0;i<45;i++)add(recording([25,0,0,0,i?0:85]))
 const r=recording([0])
 r.take.segments[0].beat=8
 r.take.frames=[[.2,85]]
 add(r)
 const picks=suggestions(result.groups)
 assert.equal(result.recordings.length,46)
 assert.equal(picks.length,1)
 assert.equal(picks[0].attempts,45)
 assert.equal(picks[0].note.bar,0)
})
