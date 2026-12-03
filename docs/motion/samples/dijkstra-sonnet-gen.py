import heapq, copy, html
INK,PAP,ACC,MUT,LIN,DIM,WHT='#1f1d2b','#f3eee4','#e8590c','#8c8575','#d3cbb9','#e4dccb','#fffdf7'
R=62
P0={'A':(260,540),'B':(620,230),'C':(700,525),'D':(1200,330),'E':(1620,560),'F':(1100,830)}
ED={'AB':7,'AC':9,'AF':14,'BC':10,'BD':15,'CD':11,'CF':2,'DE':6,'EF':10}
adj={n:{} for n in P0}
for k,w in ED.items(): adj[k[0]][k[1]]=w; adj[k[1]][k[0]]=w
dist={n:99 for n in P0}; dist['A']=0; pq=[(0,'A')]; fin=[]; ev=[]
while pq:
  d,u=heapq.heappop(pq)
  if u in fin: continue
  fin.append(u); ev.append(('pop',u,d))
  for v,w in sorted(adj[u].items()):
    if v not in fin:
      ok=d+w<dist[v]; ev.append(('rel',u,v,d+w,dist[v],ok,d,w))
      if ok: dist[v]=d+w; heapq.heappush(pq,(d+w,v))
ori=lambda k:k if fin.index(k[0])<fin.index(k[1]) else k[::-1]
CD={}
for n,(x,y) in P0.items():
  ux=uy=0
  for m in adj[n]:
    dx,dy=P0[m][0]-x,P0[m][1]-y; l=(dx*dx+dy*dy)**.5; ux+=dx/l; uy+=dy/l
  l=(ux*ux+uy*uy)**.5 or 1; CD[n]=(-ux/l,-uy/l) if l>.3 else (0,-1)
OV=(940,530,1,960,470)
RULE='Always visit the <span>closest</span> unvisited town next.'
STRIP='Rule: visit the <span>closest</span> unvisited town next.'
NS={'u':(DIM,DIM,MUT),'x':(DIM,DIM,MUT),'f':(WHT,INK,INK),'c':(ACC,ACC,'#fff'),'d':(INK,INK,PAP),'t':(WHT,ACC,ACC)}
S=dict(g={n:.05 for n in P0},st={n:'u' for n in P0},chip={n:None for n in P0},hot=set(),ed=set(),wl=set(),wt={},hw=set(),ov={},
  cap='',rule=(0,RULE),cand=['AB','0+0',0],cam=(260,540,2,960,470),ring='A',rv=False,big=False)
DL={};ES={};STG={};beats=[];pred={}
def cam_for(ns):
  xs=[P0[n][0] for n in ns]; ys=[P0[n][1] for n in ns]; cx,cy=(min(xs)+max(xs))/2,(min(ys)+max(ys))/2
  for z in (1.5,1.4,1.3,1.2,1.1):
    ok=1
    for n,(x,y) in P0.items():
      sx,sy,r,m=(x-cx)*z+960,(y-cy)*z+470,R*z,100 if n in ns else 30
      ok&=(sx-r>=m and sx+r<=1920-m and sy-r>=m and sy+r<=950-m) or sx+r<0 or sx-r>1920 or sy+r<0 or sy-r>950
    if ok: return (cx,cy,z,960,470)
  return OV
def settle():
  S['hot']=set(); S['hw']=set(); S['cand'][2]=0
  for k,(d,c) in list(S['ov'].items()):
    if c==ACC: S['ov'][k]=(d,INK)
def bt(say=None,sfx=None,tr=None,take=False,dur=None):
  if tr is None: tr='morph 1.1 ease=power2.inOut' if beats and beats[-1]['cam']!=S['cam'] else 'morph 0.7 ease=expo.out'
  beats.append(dict(copy.deepcopy(S),say=say,sfx=sfx,tr=tr,take=take,dur=dur,dl=dict(DL),es=dict(ES),stg=dict(STG)))
  DL.clear(); ES.clear(); STG.clear()
# ---- the story
S['g']['A']=.12; S['st']['A']='c'; bt(dur=0.8)
S['g']['A']=1; S['rv']=True
ES['na']=ES['la']='expo.out'; bt("You're standing in town A.",'pop',tr='morph 0.9 ease=expo.out',take=True)
S['g']['E']=1; S['cam']=OV; ES['ne']=ES['le']='expo.out'; bt("You need to reach town E,",'pop')
for n in 'BCDF': S['g'][n]=1
S['ed']=set(ED); S['wl']=set(ED); STG.update(base=.07,nodes=.08,lets=.08,wts=.06)
bt("and every road between them has a cost: minutes, miles, or dollars.",'rise',tr='morph 1.0 ease=expo.out')
for k in ('AB','BD','DE'): S['ov'][k]=(1,ACC); S['hw'].add(k)
DL.update(tbd=.3,tde=.6); ES.update(tab='power2.out',tbd='power2.out',tde='power2.out'); S['cap']='This route costs 7 + 15 + 6 = 28. Can we do better?'
bt("Here's one route, and it costs 28. Is it the cheapest?",'swoosh-soft',tr='morph 0.9 ease=power2.out')
for k in ('AB','BD','DE'): S['ov'][k]=(0,ACC)
for k in ('AF','EF'): S['ov'][k]=(1,ACC)
S['hw']={'AF','EF'}; S['cap']='Another route costs 14 + 10 = 24.'; DL['tef']=.3; ES.update(taf='power2.out',tef='power2.out')
bt("Another one costs 24. Trying every route works for six towns, but not for a whole country.",'swoosh-soft',tr='morph 0.9 ease=power2.out')
S['ov']={k:(0,ACC) for k in S['ov']}; S['hw']=set(); S['cam']=(940,530,.75,1040,660); S['cap']=''; S['rule']=(1,"<span>Dijkstra's</span> algorithm")
bt("Dijkstra's algorithm finds the answer with one rule:",None,take=True,tr='morph 1.1 ease=power2.inOut')
S['rule']=(1,RULE); bt("always visit the closest unvisited town next.",None,tr='morph 0.6 ease=power2.out')
S['cam']=OV; S['rule']=(0,RULE); S['cap']=STRIP; S['chip']={n:'∞' for n in P0}; STG.update(chips=.07)
bt("Every town gets a number,",'tick',tr='zoom-in 0.8 amount=1.5 cut ease=power3.in',take=True)
S['hot']=set(P0); bt("the cheapest cost found so far.")
settle(); S['chip']['A']='0'; S['hot']={'A'}; bt("At first that's infinity, except at A, which costs nothing.",'tick',tr='morph 0.7 ease=expo.out')
POP={'B':"Now the closest unfinished town is B, at {}.",'C':"Next closest is C, at {}.",'F':"Then F, at {},",'D':"D is next, at {},",'E':"Last comes E, at {}. Nothing is closer, so we're done."}
REL={'AB':"From A, B costs {c},",'AC':"C costs {c},",'AF':"and F costs {c}.",'BC':"Through B, C would cost {c}, worse than {o}, so it stays.",'BD':"But D, which we couldn't reach before, now costs {c}.",
 'CD':"Through C, D drops from {o} to {c},",'CF':"and F drops from {o} to {c}.",'FE':"and through F, E costs {c}.",'DE':"but its road to E would cost {c}, which is worse."}
cur='A'
for e in ev:
  settle()
  if e[0]=='pop':
    u,d=e[1:]
    if u=='A': continue
    S['st'][cur]='d'; S['st'][u]='c'; cur=u; S['ring']=u
    S['cam']=OV if u=='E' else cam_for([u]+[v for v in adj[u] if v not in fin[:fin.index(u)]])
    bt(POP[u].format(d),'ding' if u=='E' else 'click',take=u!='E')
    if u=='B':
      settle(); S['hot']={'C','F'}; bt("Nothing else can reach it cheaper, since every other road costs 9 or more.",None)
  else:
    _,u,v,c,o,ok,d,w=e; k=''.join(sorted(u+v)); S['cand']=[k,f'{d}+{w}={c}',1]; S['hw'].add(k)
    if ok:
      S['chip'][v]=str(c); S['hot'].add(v); S['st'][v]='f'
      if v in pred: S['ov'][''.join(sorted(pred[v]+v))]=(0,INK)
      pred[v]=u; S['ov'][k]=(1,ACC)
    bt(REL[u+v].format(c=c,o=o),'tick' if ok else 'drop',take=(u+v=='AB'))
    if u+v=='CF': settle(); S['hot']={'D','F'}; bt("See how each number only ever goes down, as better routes are found.")
# ---- the answer
settle(); path=['E','F','C','A']; pk=[''.join(sorted(a+b)) for a,b in zip(path,path[1:])]
for k in list(S['ov']):
  if k not in pk and S['ov'][k][0]: S['ov'][k]=(1,LIN)
for i,k in enumerate(pk): S['ov'][k]=(1,ACC); S['hw'].add(k); DL['t'+k.lower()]=i*.3; ES['t'+k.lower()]='power2.out'
for n in 'BD': S['st'][n]='x'; S['chip'][n]=None
S['st']['E']='d'; S['cap']='Follow the cheapest roads back to A.'; S['cam']=OV; S['ring']='E'; S['rv']=False
bt("Now follow the roads back from E: F, then C, then A.",'whoosh',tr='morph 1.2 ease=power2.inOut',take=True)
S['cam']=(940,530,.8,780,470); S['big']=True; S['cap']='Route A, C, F, E:  9 + 2 + 10 = 21'
bt("So the cheapest route costs 21.",'success',tr='morph 1.1 ease=power2.inOut')
S['big']=False; S['cam']=(940,530,.92,960,470); S['cap']='Closest town first, and the cheapest route builds itself.'
bt("Always visit the closest town next, and the cheapest route builds itself.",None,tr='zoom-out 0.9 amount=1.15 cut ease=power2.inOut',take=True)
S['cam']=(940,530,.8,960,440); S['cap']="Dijkstra's algorithm: the closest town, every time."
bt("That is the idea inside every route planner.",None,tr='morph 1.2 ease=power2.inOut')
# ---- markup
def at(b,i):
  return (f' data-delay="{b["dl"][i]}"' if i in b['dl'] else '')+(f' data-ease="{b["es"][i]}"' if i in b['es'] else '')
def sl(b,tr):
  cx,cy,z,ox,oy=b['cam']; s=lambda p:((p[0]-cx)*z+ox,(p[1]-cy)*z+oy)
  g=lambda n:b['g'][n]
  def bx(i,cls,x,y,w,h,st,txt=''):
    return f'<div data-id="{i}"{at(b,i)} class="{cls}" style="left:{x:.2f}px;top:{y:.2f}px;width:{w:.2f}px;height:{h:.2f}px;{st}">{txt}</div>'
  sg=lambda k:f' data-stagger="{b["stg"][k]}"' if k in b['stg'] else ''
  ly=lambda body,k:f'<div class="ly"{sg(k)}>{body}</div>'
  def sv(pre,fn):
    out=''
    for k in ED:
      a,c=ori(k); (x1,y1),(x2,y2)=s(P0[a]),s(P0[c]); d,col,wd=fn(k)
      i=pre+k.lower()
      out+=f'<line data-id="{i}"{at(b,i)} data-draw="{d}" x1="{x1:.2f}" y1="{y1:.2f}" x2="{x2:.2f}" y2="{y2:.2f}" stroke="{col}" stroke-width="{wd*z:.2f}"/>'
    return f'<svg class="sv" viewBox="0 0 1920 1080"{sg("base") if pre=="e" else ""}>{out}</svg>'
  h=sv('e',lambda k:(int(k in b['ed']),LIN,9))+sv('t',lambda k:(*b['ov'].get(k,(0,ACC)),13))
  w=''
  for k in ED:
    a,c=ori(k); (x1,y1),(x2,y2)=s(P0[a]),s(P0[c]); mx,my=(x1+x2)/2,(y1+y2)/2
    w+=bx('w'+k.lower(),'w',mx-110*z,my-24*z,220*z,48*z,f'font-size:{40*z:.2f}px;line-height:{48*z:.2f}px;text-shadow:{','.join([f'0 0 {9*z:.1f}px {PAP}']*7)};color:{ACC if k in b["hw"] else "#4a4638"};opacity:{int(k in b["wl"])}',str(ED[k]))
  nd=lt=ch=''
  for n in P0:
    r=R*z*g(n); x,y=s(P0[n]); fl,bd,lc=NS['t' if n=='E' and b['st'][n] in 'uf' else b['st'][n]]; vis=g(n)>.1
    nd+=bx('n'+n.lower(),'c',x-r,y-r,2*r,2*r,f'background:{fl};border:{8*z*g(n):.2f}px solid {bd};opacity:{int(vis)}')
    lt+=bx('l'+n.lower(),'t',x-r,y-r,2*r,2*r,f'line-height:{2*r:.2f}px;font-size:{max(.9*r,12):.2f}px;color:{lc};opacity:{int(g(n)>=1)}',n)
    cx2,cy2=s((P0[n][0]+CD[n][0]*(R+40),P0[n][1]+CD[n][1]*(R+36))); tx=b['chip'][n] or '∞'
    ch+=bx('c'+n.lower(),'t',cx2-90*z,cy2-34*z,180*z,68*z,f'line-height:{68*z:.2f}px;font-size:{56*z:.2f}px;color:{ACC if n in b["hot"] else MUT if tx=="∞" else INK};opacity:{int(b["chip"][n] is not None and g(n)>.1)}',tx)
  rx,ry=s(P0[b['ring']]); rr=R*z*g(b['ring'])
  ring=f'<div data-id="ring" data-media class="rg" style="left:{rx-rr:.2f}px;top:{ry-rr:.2f}px;width:{2*rr:.2f}px;height:{2*rr:.2f}px;opacity:{int(b["rv"])}"><i></i></div>'
  ck,ct,cv=b['cand']; a1,c1=ori(ck); (x1,y1),(x2,y2)=s(P0[a1]),s(P0[c1]); l=((x2-x1)**2+(y2-y1)**2)**.5; nx,ny=(y2-y1)/l,-(x2-x1)/l
  nx,ny=(nx,ny) if ny<0 else (-nx,-ny); mx,my=(x1+x2)/2+nx*46*z,(y1+y2)/2+ny*46*z
  cand=bx('cand','w',mx-130*z,my-26*z,260*z,52*z,f'font-size:{44*z:.2f}px;line-height:{52*z:.2f}px;color:{ACC};text-shadow:{",".join([f"0 0 {9*z:.1f}px {PAP}"]*7)};opacity:{cv}',ct)
  cap=f'<div data-id="bar" class="bar"></div><div data-id="cap" class="cp st" style="opacity:{int(not b["rule"][0] and bool(b["cap"]))}">{b["cap"] or "."}</div><div data-id="rule" class="cp ru" style="opacity:{b["rule"][0]}">{b["rule"][1]}</div>'
  if b['big']: cap+=f'<div data-id="big" class="big">21</div><div data-id="biglbl" class="biglbl">total cost</div>'
  a=f' data-say="{html.escape(b["say"])}"' if b['say'] else ''
  a+=(' data-take' if b['take'] else '')+(f' data-sfx="{b["sfx"]}"' if b['sfx'] else '')+(f' data-duration="{b["dur"]}"' if b['dur'] else '')
  a+=f' data-transition="{tr}"' if tr else ''
  return f'<section data-slide class="s"{a}>{h}{ly(w,"wts")}{ly(nd,"nodes")}{ring}{cand}{ly(lt,"lets")}{ly(ch,"chips")}{cap}</section>'
CSS='''*{margin:0;box-sizing:border-box}
.s{background:#f3eee4;font-family:"Manrope",sans-serif;overflow:hidden}
.sv,.ly{position:absolute;left:0;top:0;width:1920px;height:1080px}
.sv line{stroke-linecap:butt}
.ly>div,.cp,.big,.biglbl{position:absolute;text-align:center;font-weight:800}
.c{position:absolute;border-radius:50%}
.rg{position:absolute}.rg i{position:absolute;inset:-4px;border:7px solid #e8590c;border-radius:50%;opacity:0;animation:ping 1.5s ease-out infinite}
@keyframes ping{0%{transform:scale(1);opacity:.75}100%{transform:scale(1.5);opacity:0}}
.cp{text-align:left}.st{left:96px;top:962px;width:1728px;height:106px;font-size:40px;line-height:106px;font-weight:700;color:#4a4638}.ru{left:96px;top:64px;width:1180px;height:190px;font-size:78px;line-height:88px;color:#1f1d2b}.cp span{color:#e8590c}
.bar{position:absolute;left:0;top:950px;width:1920px;height:130px;background:#f3eee4;border-top:3px solid #d3cbb9}
.big{left:1400px;top:260px;width:440px;height:380px;font-size:340px;line-height:380px;color:#e8590c}
.biglbl{left:1400px;top:650px;width:440px;height:60px;font-size:46px;line-height:60px;font-weight:700;color:#8c8575}'''
hd='<!doctype html><html><head><meta charset="utf-8"><title>Dijkstra</title><link rel="stylesheet" href="fonts/fonts.css"><style>'+CSS+'</style></head><body>'
body=''.join(sl(b,beats[i+1]['tr'] if i+1<len(beats) else None) for i,b in enumerate(beats))
open('deck.html','w').write(hd+'<main data-deck data-width="1920" data-height="1080" data-fps="30" data-background="#f3eee4" data-music="calm, curious, soft warm piano and light pads, gentle lo-fi">'+body+'</main></body></html>')
print(len(beats),'keyframes; run:',fin,dist)
