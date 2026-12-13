import {z} from "@hono/zod-openapi"
import {demo,parts} from "../src/music.ts"
import {cleanSession} from "../src/pitchFilter.ts"
import {empty,accuracy,passages,tally,type Take,type Tally} from "../src/take.ts"
import {voiceSchema} from "./songs.ts"

const counts=z.object({heard:z.number(),points:z.number(),signed:z.number(),absolute:z.number(),flat:z.number(),sharp:z.number()})
const group=z.object({
  song:z.string(),title:z.string(),part:z.string(),
  total:counts,boundaries:z.array(z.number()),
  notes:z.array(z.object({note:voiceSchema,score:counts,attempts:z.number(),misses:z.number()})),
})
const row=z.object({id:z.number(),played:z.string(),seconds:z.number(),part:z.string(),title:z.string(),song:z.string(),accuracy:z.number().nullable()})
export const reportSchema=z.object({groups:z.array(group),recordings:z.array(row)})
export type Report=z.infer<typeof reportSchema>
type Recording=Pick<z.infer<typeof row>,"id"|"played"|"seconds"|"part"|"accuracy">&{take:Take|null}
export const ranges=["all","7d","24h"] as const
export function since(range:typeof ranges[number],now=Date.now()){
  if(range==="all")return
  return new Date(now-(range==="7d"?7:1)*86400000).toISOString()
}
const blank=()=>({...empty(),sharp:0,flat:0})
function count(t:ReturnType<typeof blank>,cents:number){
  tally(t,cents)
  if(cents>15)t.sharp++
  else if(cents< -15)t.flat++
}

// Rows arrive newest first. Use the most recent spelling for display. Each
// measured error is already relative to the tuning in its own recording.
export function scoringReport(){
  const result:Report={groups:[],recordings:[]}
  const groups=new Map<string,Report["groups"][number]>()
  function add(row:Recording){
    if(!row.take?.recorded)return
    const {take}=cleanSession(row)
    if(!take)return
    const {id,played,seconds,part}=row
    const song=take.score?.id??demo.id
    const title=take.score?.title??demo.title
    const track=take.score?.track??demo.tracks[parts.findIndex(p=>p===part)]
    if(!track)return
    const key=JSON.stringify([song,part])
    let group=groups.get(key)
    if(!group){
      group={song,title,part,boundaries:take.score?.boundaries??demo.boundaries,total:blank(),
        notes:track.map(note=>({note,score:blank(),attempts:0,misses:0}))}
      groups.set(key,group)
      result.groups.push(group)
    }
    const total=empty()
    for(const [,c] of take.frames){
      count(group.total,c)
      tally(total,c)
    }
    result.recordings.push({id,played,seconds,part,title,song,accuracy:accuracy(total)})
    // Match through the transport segments, even for a seek, tempo change
    // or repeated bar. Repeating a note within one take is still one attempt.
    const heard=new Map<number,Tally>()
    let cursor=0
    for(const p of passages(take)){
      const n=group.notes[p.index]
      if(!n||n.note.start!==track[p.index].start||n.note.midi!==track[p.index].midi)continue
      while(cursor<take.frames.length && take.frames[cursor][0]<p.end){
        const [time,cents]=take.frames[cursor++]
        if(time<p.at)continue
        count(n.score,cents)
        let sample=heard.get(p.index)
        if(!sample)heard.set(p.index,sample=empty())
        tally(sample,cents)
      }
    }
    for(const [i,t] of heard){
      if(t.heard<3)continue
      const n=group.notes[i]
      n.attempts++
      if(t.points/t.heard<85)n.misses++
    }
  }
  return {add,result}
}
