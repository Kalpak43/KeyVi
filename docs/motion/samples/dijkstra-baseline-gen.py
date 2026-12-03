import math
N=dict(A=(200,640),B=(500,400),C=(500,880),D=(860,400),E=(860,880),F=(1180,640))
E=dict(AB=4,AC=2,BC=1,BD=5,CD=8,CE=10,DE=2,DF=6,EF=3)
W='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen'.split()
dist={v:math.inf for v in N};dist['A']=0;par={};Q={'A':0};order=[];steps=[]
while Q:
 u=min(Q,key=lambda v:(Q[v],v));d=Q.pop(u);order.append(u);ch=[]
 for e,w in E.items():
  v=e.replace(u,'')
  if len(v)==1 and v not in order and d+w<dist[v]:ch.append((v,dist[v],d+w));dist[v]=Q[v]=d+w;par[v]=u
 steps.append((u,d,ch))
key=lambda a,b:''.join(sorted(a+b))
ori=lambda e:sorted(e,key=order.index)
route=['F'];pe=[]
while route[-1] in par:pe.append(key(par[route[-1]],route[-1]));route.append(par[route[-1]])
route=route[::-1]
NC=dict(u=('#1e293b','#475569','#e2e8f0','#64748b'),f=('#1e293b','#f59e0b','#fde68a','#fbbf24'),c=('#f59e0b','#fde68a','#0b1220','#fbbf24'),d=('#0f766e','#2dd4bf','#ecfeff','#5eead4'))
D=lambda dl:f' data-delay="{dl:g}"' if dl else ''
def dv(i,x,y,css,t='',c='',dl=0,ex=''):return f'<div data-id="{i.lower()}"{D(dl)}{ex} class="{c}" style="left:{x:g}px;top:{y:g}px;{css}">{t}</div>'
def ln(i,a,b,col,w,dr,op,dl=0):
 (x1,y1),(x2,y2)=N[a],N[b];L=math.dist(N[a],N[b]);ux,uy=(x2-x1)/L*64,(y2-y1)/L*64
 return f'<line data-id="{i.lower()}" x1="{x1+ux:.1f}" y1="{y1+uy:.1f}" x2="{x2-ux:.1f}" y2="{y2-uy:.1f}" data-draw="{dr}"{D(dl)} style="stroke:{col};stroke-width:{w};opacity:{op}"/>'
def kf(S):
 big=S['ttl']=='big';tree={key(p,v) for v,p in S['par'].items()};dim=lambda e:.25 if S['dim'] and e not in pe else 1
 o=[dv('ttl',960 if big else 120,470 if big else 70,f'font-size:{110 if big else 34}px;font-weight:800;color:{"#f8fafc" if big else "#64748b"}',"Dijkstra's algorithm",'c' if big else '')]
 if big:o+=[dv('ul',700,660,'width:520px;height:6px;border-radius:3px','','ul',ex=' data-media')];o.append(dv('sub',960,590,'font-size:44px;color:#94a3b8','the shortest path, one step at a time','c'))
 if S['cap']:o.append(dv('cap',120,120,'font-size:60px;font-weight:800;color:#f8fafc',S['cap']))
 if S['nodes']:
  o.append('<svg class="g" viewBox="0 0 1920 1080">'+''.join(ln('e-'+e,*e,'#334155',6,S['ed'],dim(e),S['edl'] and .1*i+.01)+ln('t-'+e,*ori(e),'#2dd4bf',8,int(e in tree),.7)+ln('p-'+e,*ori(e)[::-1],'#fde047',12,int(S['path'] and e in pe),1,S['pdl'] and .35*pe.index(e)+.01 if e in pe else 0) for i,e in enumerate(E))+'</svg>')
  for e,w in (E.items() if S['wts'] else []):
   (x1,y1),(x2,y2)=N[e[0]],N[e[1]];L=math.dist(N[e[0]],N[e[1]]);nx,ny=(y1-y2)/L,(x2-x1)/L
   if ny>0 or ny==0 and nx>0:nx,ny=-nx,-ny
   o.append(dv('w-'+e,(x1+x2)/2+nx*36,(y1+y2)/2+ny*36,f'font-size:36px;font-weight:600;color:#94a3b8;opacity:{dim(e)}',w,'c'))
  for i,(v,(x,y)) in enumerate(N.items()):
   f,b,l,bc=NC[S['st'][v]];dl=S['ndl'] and .15*i+.01;by=y-100 if y<600 else y+100
   o+=[dv('n-'+v,x-56,y-56,f'width:112px;height:112px;border-radius:50%;box-sizing:border-box;background:{f};border:6px solid {b}',dl=dl),dv('l-'+v,x,y,f'font-size:52px;font-weight:800;color:{l}',v,'c',dl)]
   if S['bad']:o.append(dv('d-'+v,x,by,f'font-size:44px;font-weight:700;color:{bc}',S['dd'].get(v,'∞'),'c'))
 if S['sg']:o+=[dv('sg-'+v,N[v][0],N[v][1]-92,'font-size:24px;font-weight:700;letter-spacing:3px;color:#94a3b8',t,'c') for v,t in (('A','START'),('F','GOAL'))]
 if S['ring']:x,y=N[S['ring']];o.append(dv('ring',x-75,y-75,'width:150px;height:150px;border-radius:50%;box-sizing:border-box;border:4px solid #fbbf24','<div class="pl"></div>',ex=' data-media data-media-start="enter"'))
 if S['panel']:
  o+=[dv('qp',1380,300,f'width:460px;height:{S["ph"]}px;border-radius:28px;background:#111a2e;border:2px solid #1e293b'),dv('qh',1420,330,'font-size:28px;font-weight:700;letter-spacing:3px;color:#64748b',S['qhd'])]
  for i,(v,x) in enumerate(S['q']):
   y=400+i*100;h=v==S['qh']
   o+=[dv('qb-'+v,1410,y,f'width:400px;height:80px;border-radius:40px;background:{"#f59e0b" if h else "#1e293b"}'),dv('ql-'+v,1465,y+40,f'font-size:40px;font-weight:800;color:{"#0b1220" if h else "#e2e8f0"}',v,'c'),dv('qd-'+v,1750,y+40,f'font-size:40px;font-weight:700;color:{"#0b1220" if h else "#fbbf24"}',x,'c')]
  n=len(route)-1;rd=lambda i:S['pdl'] and .35*(n-i)+.01
  if S['route']:o+=[dv(f'rl{i}',1610+(i-n/2)*68,430,'font-size:48px;font-weight:800;color:#fde047',v,'c',rd(i)) for i,v in enumerate(route)]+[dv(f'ra{i}',1644+(i-n/2)*68,430,'font-size:34px;font-weight:700;color:#a16207','→','c',rd(i)) for i in range(n)]
  if S['route']>1:o.append(dv('tt',1610,520,'font-size:44px;font-weight:700;color:#f8fafc',f'{dist["F"]} minutes','c'))
 if S['rec']:o+=[dv(f'r{i}',1400,660+i*80,'font-size:40px;font-weight:600;color:#e2e8f0',f'<b style="color:#fbbf24">{i+1}</b>&nbsp; {t}',dl=S['rdl'] and 1.1*i+.01) for i,t in enumerate(('Settle the closest','Update neighbours','Repeat'))]
 return ''.join(o)
S=dict(ttl='big',cap='',nodes=0,ed=0,edl=0,ndl=0,wts=0,bad=0,sg=0,dd={},st={v:'u' for v in N},par={},q=[],qh='',panel=0,ph=440,qhd='CLOSEST FIRST',ring='',path=0,pdl=0,dim=0,route=0,rec=0,rdl=0)
K=[]
def b(say,tr='morph 0.8 ease=power3.out',sfx='',take=0,dur=0,**u):
 S.update(u);K.append((dict(S),say,tr,sfx,take,dur));S.update(ndl=0,edl=0,pdl=0,rdl=0)
b("How does a map app find the fastest route, in a split second?",take=1)
b("Picture the map as a graph. Each place is a dot,",'morph 1 ease=power3.out','pop',ttl='small',cap='Places are dots',nodes=1,ndl=1)
b("each road is a line between two places,",sfx='swoosh-soft',cap='Roads are lines',ed=1,edl=1)
b("and every road has a cost, like minutes of driving.",cap='Every road has a cost',wts=1)
b("We want the cheapest route from A to F.",cap='Cheapest route: A to F',sg=1)
b("Dijkstra's idea: keep the best distance found so far to every place. At first, that's infinity,",take=1,cap='Best distance so far',bad=1)
b("except at the start, where it's zero.",cap='The start costs zero',dd={'A':0})
b("A list holds the places we can reach, closest first.",cap='Closest first',panel=1,q=[('A',0)],st=dict(S['st'],A='f'))
pre=['Take the closest:','The closest now is','Next comes','Then','Then']
for k,(u,d,ch) in enumerate(steps):
 last=k==len(steps)-1
 b(f"Finally the goal, {u}, at {W[d]}. Its distance is final, so we're done." if last else f"{pre[k]} {u}, at {W[d]}.",'morph 0.7 ease=power3.out','tick',k==0,cap=f'Closest: {u}',st=dict(S['st'],**{u:'c'}),ring=u,qh=u)
 if k==1:b(f"Every other route to {u} starts with a longer road, so {W[d]} is final.",cap='The closest is final',st=dict(S['st'],**{u:'d'}))
 if last:break
 p=[f"{v} costs {W[n]}" if o==math.inf else f"{v} drops from {W[o]} to {W[n]}" for v,o,n in ch]
 q=sorted([t for t in S['q'] if t[0]!=u and t[0] not in [c[0] for c in ch]]+[(v,n) for v,o,n in ch],key=lambda t:(t[1],t[0]))
 b(f"From {u}, "+(', '.join(p[:-1])+', and ' if len(p)>1 else '')+p[-1]+'.',cap=f"Update {u}'s neighbours",st=dict(S['st'],**{u:'d'},**{v:'f' for v,o,n in ch}),q=q,qh='',dd=dict(S['dd'],**{v:n for v,o,n in ch}),par=dict(S['par'],**{v:u for v,o,n in ch}))
b("To find the route, start at the goal and follow each place back to the one that improved it.",sfx='rise',take=1,cap='Trace it back',st=dict(S['st'],F='d'),ring='',path=1,pdl=1,dim=1,q=[],qhd='ROUTE',ph=300,route=1)
b(f"{', '.join(route)}. {W[dist['F']].capitalize()} minutes, even though it takes {W[len(pe)]} roads.",sfx='success',cap=f"Shortest path: {dist['F']}",route=2)
b("So the recipe is simple: settle the closest place, update its neighbours, and repeat.",cap='The whole algorithm',rec=1,rdl=1)
b("That's Dijkstra's algorithm. It always finds the best route, as long as no road has a negative cost.",dur=4,cap='Costs must not be negative')
h=''.join(f'<section data-slide class="s" data-say="{say}"'+' data-take'*take+(f' data-sfx="{sfx}"' if sfx else '')+(f' data-duration="{dur}"' if dur else '')+(f' data-transition="{K[i+1][2]}"' if i+1<len(K) else '')+f'>{kf(s)}</section>\n' for i,(s,say,tr,sfx,take,dur) in enumerate(K))
css='.s{background:#0b1220;font-family:"Inter",sans-serif;color:#e2e8f0}.s>*{position:absolute;margin:0;white-space:nowrap}.c{transform:translate(-50%,-50%)}svg.g{left:0;top:0;width:1920px;height:1080px;fill:none}.pl{position:absolute;inset:-4px;border-radius:50%;border:4px solid #fbbf24;animation:pl 1.8s ease-out infinite}@keyframes sw{to{background-position:0 0}}.ul{background:linear-gradient(90deg,#1e293b 0 40%,#fbbf24 50%,#1e293b 60% 100%) 100% 0/300% 100%;animation:sw 2.4s ease-in-out infinite}@keyframes pl{from{transform:scale(1);opacity:.7}to{transform:scale(1.45);opacity:0}}'
open('deck.html','w').write(f'<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="fonts/fonts.css"><style>{css}</style></head><body><main data-deck data-width="1920" data-height="1080" data-fps="30" data-background="#0b1220" data-music="calm curious lo-fi, soft piano">\n{h}</main></body></html>')
print(len(K),'keyframes,',sum(len(k[1].split()) for k in K),'words')
