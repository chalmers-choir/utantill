import type {Report} from "@utantill/core/report"
import {empty, bias, deviation} from "@utantill/core/take"
import {tuned} from "@utantill/core/music"

export type Group=Report["groups"][number]
export function totals(groups:Group[]){
  const total={...empty(),sharp:0,flat:0}
  for(const {total:t} of groups){
    total.heard+=t.heard
    total.points+=t.points
    total.signed+=t.signed
    total.absolute+=t.absolute
    total.sharp+=t.sharp
    total.flat+=t.flat
  }
  return total
}

export function suggestions(groups:Group[]){
  const candidates=groups.flatMap(group=>group.notes.flatMap(({note,score,attempts,misses},index)=>{
    if(!misses||score.absolute/score.heard<=15)return []
    // Capped loss stops a single octave error from dominating. Favour
    // recurring misses, while still giving feedback after the first take.
    const priority=(100-score.points/score.heard)*(misses/(attempts+1))
    const direction=score.flat>score.heard*0.6 && bias(score)<-15?"flat":
      score.sharp>score.heard*0.6 && bias(score)>15?"sharp":"variable"
    const number=1+index-group.notes.findIndex(n=>n.note.bar===note.bar)
    return [{group,note,number,priority,direction,attempts,misses,offset:bias(score),distance:deviation(score)}]
  }))
  const picks:typeof candidates=[]
  for(const item of candidates.sort((a,b)=>b.priority-a.priority)){
    if(picks.some(p=>p.group===item.group && p.note.bar===item.note.bar))continue
    picks.push(item)
    if(picks.length===3)break
  }
  return picks
}

export function averageRoll(group:Group){
  const targets=group.notes.map(({note,score},index)=>({
    at:note.start,end:note.start+note.duration,index,voice:note,score,
    boundary:group.boundaries[note.bar],midi:tuned(note)
  }))
  let low=Infinity,high=-Infinity
  for(const p of targets){
    const avg=p.midi+bias(p.score)/100
    low=Math.min(low,p.midi,avg)
    high=Math.max(high,p.midi,avg)
  }
  const bottom=Math.round(low)-1
  return {targets,trace:[],bottom,top:Math.max(bottom+7,Math.round(high)+1)}
}
