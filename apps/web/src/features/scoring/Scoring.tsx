import { recordingNotice } from "../../shared/recordingNotice";
import {MixPlayer} from "./MixPlayer"
import {time} from "../../shared/time";
import {useEffect,useMemo,useState} from "react"
import {Link} from "@tanstack/react-router"
import {AudioLines, ChevronRight, Repeat2} from "lucide-react"
import type {Report} from "@utantill/core/report"
import {Review,type Session} from "./Review"
import {Button} from "../../shared/ui/button"
import {PitchRoll,pitchColor} from "./PitchRoll"
import {cleanSession} from "@utantill/core/pitchFilter"
import {accuracy,bias,deviation,signed} from "@utantill/core/take"
import {averageRoll,suggestions,totals,type Group} from "./pitchSummary"
import "./scoring.css"

const periods=[["all","All time"],["7d","Last 7 days"],["24h","Last 24 hours"]]
const label=(g:Group)=>g.title+" · "+g.part

function Overview({groups}:{groups:Group[]}){
  const total=totals(groups)
  const offset=bias(total)
  const portions=[
    {label:"Flat",value:total.flat,color:pitchColor(-20)},
    {label:"In tune",value:total.heard-total.flat-total.sharp,color:pitchColor(0)},
    {label:"Sharp",value:total.sharp,color:pitchColor(20)},
  ]
  const focus=useMemo(()=>suggestions(groups),[groups])
  if(!total.heard)return <section className="paper">No pitch was detected in these recordings. You can still listen to them below.</section>
  return <>
    <section className="paper overview">
      <div className="metrics">
        <div><b>{accuracy(total)}%</b>Accuracy</div>
        <div><b style={{color:pitchColor(offset)}}>{signed(offset)}¢</b>Avg. offset</div>
        <div><b>{deviation(total)}¢</b>Avg. distance</div>
      </div>
      <div className="distribution">
        <div className="bands">{portions.map(p=><i key={p.label} style={{flex:p.value,background:p.color}}/>)}</div>
        <div className="row">{portions.map(p=><span key={p.label} style={{color:p.color}}>{p.label} {Math.round(p.value*100/total.heard)}%</span>)}</div>
      </div>
      <p>Negative is flat, positive is sharp. In tune is within 15 cents of the target. Distance counts errors in either direction.</p>
    </section>
    <h2>What to practise</h2>
    <section className="paper">
      {focus.length?focus.map(({note,number,group,offset,distance,direction,attempts,misses})=>
        <div className="focusRow" key={JSON.stringify([group.song,group.part,note.bar])}>
          <div className="noteBadge" style={{color:direction==="variable"?"#885618":pitchColor(offset)}}>{note.name}</div>
          <div className="where">
            <strong>Bar {note.bar+1} · Note {number}{note.word && note.word!=="_"?" · “"+note.word+"”":""}</strong>
            <p>{label(group)}</p>
          </div>
          <div className="advice">
            <strong>{direction==="variable"?`Variable pitch · ${distance}¢ avg. distance`:`${Math.abs(offset)}¢ ${direction} on average`}</strong>
            <p>{misses} of {attempts} {attempts===1?"take":"takes"} outside 15¢ · {direction==="variable"?"Hold the note steady":distance>=100?"Check the starting pitch":direction==="flat"?"Aim higher":"Aim lower"}</p>
          </div>
          <Button variant="outline" asChild><Link to="/" search={{song:group.song,part:group.part,bar:note.bar+1}}><Repeat2 size={16}/>Loop bar {note.bar+1}</Link></Button>
        </div>
      ):<p>{groups.some(g=>g.notes.some(n=>n.attempts))?"No clear trouble spots in this range. Try another passage.":"Sing a longer phrase to get note suggestions."}</p>}
    </section>
  </>
}

function AveragePitch({group}:{group:Group}){
  const roll=useMemo(()=>averageRoll(group),[group])
  const [position,seek]=useState(()=>roll.targets.find(t=>t.score.heard)?.at??0)
  const duration=group.boundaries.at(-1)!
  const current=roll.targets.find(t=>t.at<=position && position<t.end)
  return <div className="averageChart">
    <div className="row">
      <strong>{current?`Bar ${current.voice.bar+1} · ${current.voice.name} · ${current.score.heard?signed(bias(current.score))+"¢":"No pitch"}`:"Rest"}</strong>
      <p>Colored lines show the mean pitch for each note.</p>
    </div>
    <PitchRoll averages roll={roll} position={position} duration={duration} jump={seek}/>
    <input aria-label="Average pitch position" type="range" value={position} min={0} max={duration} step={0.01} style={{backgroundSize:100*position/duration+"% 100%"}} onChange={ev=>seek(+ev.target.value)}/>
  </div>
}

export function Scoring({url,waitForSave}:{url:string;waitForSave:()=>Promise<string>}){
  const [range,period]=useState("all")
  const [data,setData]=useState<Report>()
  const [review,select]=useState<Session>()
  const [selected,choose]=useState("")
  const [count,show]=useState(20)
  const [loading,open]=useState<number>()
  const [error,fail]=useState("")
  const [warning,warn]=useState("")
  useEffect(()=>{
    const controller=new AbortController()
    setData(undefined)
    fail("")
    void waitForSave().then(message=>{
      if(!controller.signal.aborted)warn(message)
      return fetch(url+"/scoring?range="+range,{signal:controller.signal})
    }).then(r=>{
      if(!r.ok)throw Error()
      return r.json()
    }).then((report:Report)=>{if(!controller.signal.aborted)setData(report)})
    .catch(()=>{if(!controller.signal.aborted)fail("Could not load scores. Reload to try again.")})
    return ()=>controller.abort()
  },[url,range,waitForSave])
  async function view(id:number){
    open(id)
    fail("")
    try{
      const response=await fetch(url+"?id="+id)
      if(!response.ok)throw Error()
      const [session]:Session[]=await response.json()
      if(!session?.take)throw Error()
      select(cleanSession(session))
    }catch{fail("Could not load this recording. Please try again.")}
    finally{open(undefined)}
  }
  if(review?.take)return <Review session={review} take={review.take} back={()=>select(undefined)}/>
  const group=data?.groups.find(g=>JSON.stringify([g.song,g.part])===selected)
  const rows=data?.recordings.filter(r=>!group||r.song===group.song&&r.part===group.part)??[]
  const chart=group??(data?.groups.length===1?data.groups[0]:undefined)
  return <main className="wrap catalog scoring">
    <div className="row heading">
      <h1>Scoring</h1>
      <div className="parts" role="group" aria-label="Scoring period">
        {periods.map(([value,name])=><button key={value} disabled={!!loading} aria-pressed={range===value} onClick={()=>{period(value);show(20)}}>{name}</button>)}
      </div>
    </div>
    <p className="recordingNotice">{recordingNotice}</p>
    {warning && <p role="status" className="problem">{warning}</p>}
    {error && <p role="alert" className="problem">{error}</p>}
    {!data?!error&&<p>Loading scores…</p>:!rows.length?
      <section className="paper"><div className="empty">
        <AudioLines/><h2>{range==="all"?"No recordings yet":"No recordings in this period"}</h2>
        <p>Choose Record before you play to save your voice and pitch here.</p>
        <Link to="/">Start practising</Link>
      </div></section>:<>
      <div className="row searchLine">
        <select aria-label="Song and voice part" value={group?selected:""} onChange={ev=>{choose(ev.target.value);show(20)}}>
          <option value="">All songs and parts</option>
          {data.groups.map(g=>{
            const id=JSON.stringify([g.song,g.part])
            return <option key={id} value={id}>{label(g)}</option>
          })}
        </select>
        <p>{rows.length} {rows.length===1?"recording":"recordings"} · {time(rows.reduce((sum,r)=>sum+r.seconds,0))}</p>
      </div>
      <Overview groups={group?[group]:data.groups}/>
      {chart && chart.total.heard>0?
        <details className="paper combined">
          <summary>Average pitch <span>{label(chart)}</span></summary>
          <AveragePitch key={JSON.stringify([chart.song,chart.part])} group={chart}/>
        </details>:data.groups.length>1&&<p className="chartHint">Select a song and part above to see its average pitch on the piano roll.</p>}
      <h2>Recordings</h2>
      <MixPlayer rows={data.recordings} song={group?.song}/>
      <section className="paper recordings">
        {rows.slice(0,count).map(r=>
          <button key={r.id} className="record" disabled={!!loading} onClick={()=>void view(r.id)}>
            <AudioLines className="soundIcon"/>
            <div><b>{r.title}</b><p>{new Date(r.played).toLocaleString()}</p></div>
            <span>{r.part}</span><span>{time(r.seconds)}</span>
            <span>{r.accuracy===null?"Unscored":r.accuracy+"%"}</span>
            <span className="accent">{loading===r.id?"Opening…":"Review"}<ChevronRight/></span>
          </button>)}
        {rows.length>count&&<Button variant="outline" onClick={()=>show(count+20)}>More recordings</Button>}
      </section>
    </>}
  </main>
}
