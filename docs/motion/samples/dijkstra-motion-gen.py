import copy,html
P,I,M,X='#F3EFE6','#22201C','#B3AC9E','#E2532D'
N=dict(a=(260,575),b=(700,335),c=(675,805),d=(1185,320),e=(1205,790),f=(1650,555))
E=[('a','b',4),('a','c',2),('c','b',1),('b','d',5),('c','d',8),('c','e',10),('d','e',2),('d','f',4),('e','f',3)]
K=lambda u,v:''.join(sorted(u+v));W={K(a,b):w for a,b,w in E};U=str.upper
nb=lambda u:[b if a==u else a for a,b,w in E if u in(a,b)]
D={n:None for n in N};D['a']=0;dn=[];pr={};ev=[]
while len(dn)<6:
 u=min((n for n in N if n not in dn and D[n] is not None),key=D.get);ev.append(('v',u))
 for v in nb(u):
  if v in dn:continue
  nd=D[u]+W[K(u,v)];ok=D[v] is None or nd<D[v];ev.append(('r',u,v,nd,ok,D[v]))
  if ok:D[v]=nd;pr[v]=u
 dn.append(u)
dr={K(e[1],e[2]):e[1:3] for e in ev if e[0]=='r'}
pa=['f'];[pa.append(pr[pa[-1]]) for _ in range(9) if pa[-1]!='a'];pa=pa[::-1];PE=[K(a,b) for a,b in zip(pa,pa[1:])]
def cam(ns,z=1.45,R=(96,200,1824,1000)):
 xs,ys=[N[n][0] for n in ns],[N[n][1] for n in ns];x0,x1,y0,y1=min(xs)-150,max(xs)+150,min(ys)-150,max(ys)+100
 s=min(z,(R[2]-R[0])/(x1-x0),(R[3]-R[1])/(y1-y0));return(max(60-s*150,min(1860-s*1760,(R[0]+R[2])/2-s*(x0+x1)/2)),max(200-s*220,min(1040-s*900,(R[1]+R[3])/2-s*(y0+y1)/2)),s)
def ln(i,p,q,sw,c,d=1,op=1,dl=0):return f'<line data-id="{i}" x1="{p[0]}" y1="{p[1]}" x2="{q[0]}" y2="{q[1]}" data-draw="{d}"{f" data-delay={dl}" if dl else ""} style="color:{c};stroke-width:{sw}px;opacity:{op}"/>'
def tx(i,x,y,c,t,sz,op=1,wt=700,al='left',cl='t'):return f'<div class="{cl}" data-id="{i}" style="{al}:{x}px;top:{y}px;color:{c};font-size:{sz}px;font-weight:{wt};opacity:{op}">{t}</div>'
RS={'hid':(0,P,P,P),'idle':(116,P,M,M),'front':(116,P,I,I),'cur':(132,X,X,P),'done':(116,I,I,P)}
def graph(g,f):
 tx_,ty,s=g['cam'];o=[f'<div class="cam" style="transform:translate({tx_:.1f}px,{ty:.1f}px) scale({s:.4f})"><svg class="w" width="1920" height="1080"><g{" data-stagger=0.07" if f.get("stag") else ""}>']
 o+=[ln('e-'+K(a,b),N[a],N[b],6,*g['ec'].get(K(a,b),(M,)),g['ed'],g['eo'].get(K(a,b),1),f.get('edl',{}).get(K(a,b),0)) for a,b,w in E]+['</g>']
 o+=[ln('o-'+k,N[u],N[v],11,c,d,1,dl) for k,(u,v) in dr.items() for c,d,dl in [g['ov'].get(k,(I,0,0))]]+['</svg>']
 if g['ws']:
  o.append(f'<div{" data-delay=0.5" if f.get("stag") else ""}>')
  for a,b,w in E:
   (x1,y1),(x2,y2)=N[a],N[b];mx,my=(x1+x2)/2,(y1+y2)/2;nx,ny=y1-y2,x2-x1;l=(nx*nx+ny*ny)**.5;nx,ny=nx/l,ny/l
   if (mx-955)*nx+(my-560)*ny<0:nx,ny=-nx,-ny
   c,op,sz=g['wc'].get(K(a,b),(M,1,38));o.append(tx('w-'+K(a,b),round(mx+nx*46),round(my+ny*46),c,w,sz,op))
  o.append('</div>')
 if g['ring']:x,y=N[g['ring']];o.append(f'<div class="rw" data-id="ring-{g['ring']}" data-media data-media-start="enter" style="left:{x-66}px;top:{y-66}px"><div class="rg"></div></div>')
 o.append(f'<div{" data-stagger=0.07" if f.get("nst") else ""}{" data-ease=expo.out" if f.get("stag") else ""}>')
 for n,(x,y) in N.items():
  r=g['ro'][n];d,bg,bc,lc=RS[r];op=g['no'].get(n,1);o.append(f'<div><div class="c" data-id="n-{n}" style="left:{x-d/2}px;top:{y-d/2}px;width:{d}px;height:{d}px;background:{bg};border-color:{bc};border-width:{5 if d else 0}px;opacity:{op}"></div>'+tx('l-'+n,x,y,lc,U(n),52,op if d else 0))
  if g['tg'] and n in g['tg']:t,c,sz=g['tg'][n];o.append(tx('t-'+n,x,y+(82+sz/2)*(1 if y>600 else -1),c,t,sz,op))
  o.append('</div>')
 return ''.join(o)+'</div></div>'
def fx(it):
 if it[0]=='c':_,i,x,y,d,c=it;return f'<div class="c" data-id="{i}" style="left:{x-d/2}px;top:{y-d/2}px;width:{d}px;height:{d}px;background:{c};border-width:0"></div>'
 if it[0]=='ln':return '<svg class="w" width="1920" height="1080">'+ln(*it[1:])+'</svg>'
 return tx(*it[1:],cl='f')
S=[];g=dict(cam=(960-3.5*260,540-3.5*575,3.5),ro={n:'hid' for n in N}|{'a':'cur'},ed=0,ec={},eo={},ov={},ws=0,wc={},tg=None,ring='a',no={},cap=None)
def B(say,tin=None,sfx=None,take=0,fx=None,gr=1,dur=None,f={},**kw):
 g.update(kw);S.append(dict(say=say,tin=tin,sfx=sfx,take=take,fx=fx or[],g=copy.deepcopy(g) if gr else None,f=f,dur=dur));g['ov']={k:(c,d,0) for k,(c,d,_) in g['ov'].items()}
B("How does your phone find the fastest way across a city?",take=1,gr=0,fx=[('t','h1',1040,280,I,'Shortest',150,1,700,'right'),('t','h2',1040,430,I,'path',150,1,700,'right'),('c','dot',960,540,44,X)])
B("Think of a city as places joined by roads. You start here, at A,",'zoom-in 0.6 amount=3 cut ease=power3.in','whoosh')
B("and you want to reach F.",'morph 1.2','pop',cam=cam(N),ro=g['ro']|{'f':'front'})
B("In between are many roads, and each one has a length.",'morph 1.2','swoosh-soft',f=dict(stag=1),ro=g['ro']|{n:'idle' for n in 'bcde'},ed=1,ws=1)
R4=[K('a','b'),K('b','d'),K('d','f')]
B("The obvious route, through B and D, adds up to thirteen.",'morph 0.9',f=dict(edl={k:i*.15 for i,k in enumerate(R4)}),cap='The obvious route: 13',ec={k:(I,) for k in R4},wc={k:(I,1,44) for k in R4},ro=g['ro']|{'b':'front','d':'front'})
B("But is there a shorter one?",'morph 0.7',cap='Is there a shorter one?',ec={},wc={},ro=g['ro']|{'b':'idle','d':'idle'})
B("In 1956, Edsger Dijkstra found a better way.",'morph 0.8',take=1,cap="Dijkstra's algorithm")
B("Give every place a label: the shortest distance found so far.",'morph 0.8','tick',f=dict(nst=1),cap='Best distance so far',tg={n:('∞',M,44) for n in N},ro=g['ro']|{'f':'idle'})
B("The start is zero. Everything else is infinity, for now.",'morph 0.6',tg=g['tg']|{'a':('0',X,44)})
L=["Now repeat one simple rule. Visit the closest place you haven't finished,","and check each road out of it. B is four away,","and C is two.",
"A is done. The closest unfinished place is now C, at two.","Through C, B is two plus one: three. That beats four, so B's label drops.","D is ten,","and E is twelve.",
"Next closest: B, at three.","Through B, D drops from ten to eight.","Then D, at eight.","E drops to ten,","and F gets twelve.","Then E, at ten.",
"Through E, F would be thirteen. No better, so it stays twelve.","Finally, F. Its label is final: twelve."]
cur=None;dn=[];pd={};first=1
for j,(e,say) in enumerate(zip(ev,L)):
 tg={n:(t,I if c!=M else M,sz) for n,(t,c,sz) in g['tg'].items()};ov={k:(I if c==X else c,d,0) for k,(c,d,_) in g['ov'].items() if c!=M}
 cap=('Visit the closest' if e[0]=='v' else 'Check its roads') if j<7 else None;ro=dict(g['ro']);sfx=None
 if e[0]=='v':
  u=e[1]
  if cur:ro[cur]='done';dn.append(cur)
  ro[u]='cur';cur=u;B(say,'morph 1',cam=cam([u]+[v for v in nb(u) if v not in dn],1.18),ro=ro,ring=u,tg=tg,ov=ov,cap=cap);continue
 _,u,v,nd,ok,old=e
 if ok:
  if v in pd:ov[K(pd[v],v)]=(I,0,.35)
  pd[v]=u;ov[K(u,v)]=(X,1,0);tg[v]=(str(nd),X,44);ro[v]='front' if ro[v]=='idle' else ro[v]
  sfx='ding' if old is not None and first else ('tick' if j<7 else None);first=first and old is None
 else:ov[K(u,v)]=(M,1,0)
 B(say,'morph 0.7 ease=power2.out',sfx,ro=ro,tg=tg,ov=ov,cap=cap)
tg={n:(t,M if n not in pa else (X if n in 'af' else I),44) for n,(t,c,sz) in g['tg'].items()}
B("Now follow the labels back,",'morph 1.2',take=1,cam=cam(N),cap=None,ring=None)
B("and the shortest route appears: A, C, B, D, F.",'morph 0.9','success',cap='A → C → B → D → F',
  ro={n:'cur' if n in 'af' else 'done' for n in N},no={n:1 if n in pa else .3 for n in N},ov={k:(X,1,PE.index(k)*.15) if k in PE else (I,0,0) for k in dr},
  eo={k:1 if k in PE else .35 for k in W},wc={k:(I,1,38) if k in PE else (M,.4,38) for k in W},tg=tg)
END=copy.deepcopy(g);END['ov']={k:(c,d,0) for k,(c,d,_) in END['ov'].items()};B("Twelve: shorter than the obvious thirteen, even though it uses more roads.",'morph 0.8',cap='12, not 13',tg=tg|{'f':('12',X,84)})
B("Why can we trust it? Roads never have negative length,",'morph 1.1',take=1,cam=cam('abc',1.6),cap='No road is negative',tg=tg,wc=g['wc']|{k:(I,1,52) for k in ('ab','ac','bc')})
B("so once a place is the closest, no detour can ever beat it.",'morph 0.8',cap='So the closest is final',ro=g['ro']|{'a':'done','c':'cur'},ring='c',tg=tg|{'a':('0',I,44),'c':('2',X,64)})
WD=['Map apps','The internet','Video games'];EC=cam(N,R=(900,180,1824,1000))
for k,say in enumerate(["That's why it's everywhere: in map apps,","in the routers that carry the internet,","and in games, guiding characters around walls."]):
 B(say,'morph 1.1' if k==0 else 'morph 0.7 ease=expo.out','swoosh-soft' if k==0 else None,take=k==0,**(END|dict(cam=EC,cap=None)),
   fx=[('t','w'+str(j),96+(j>k)*120,300+j*180,I if j==k else M,w,120,int(j<=k)) for j,w in enumerate(WD)]+[('ln','ul',(100,432+k*180),(380,432+k*180),12,X)])
B("Always visit the closest place next. That's Dijkstra's algorithm.",'morph 1',take=1,dur=3,
  fx=[('t','e1',96,330,M,"Dijkstra's algorithm",40,1,500),('t','e2',96,390,I,'Always visit',96),('t','e3',96,496,X,'the closest',96),('t','e4',96,602,I,'place next.',96)])
css=f"""<link rel="stylesheet" href="fonts/fonts.css"><style>.s{{background:{P};font-family:"Space Grotesk",sans-serif;color:{I};overflow:hidden}}
.cam{{position:absolute;left:0;top:0;width:1920px;height:1080px;transform-origin:0 0}}.w{{position:absolute;left:0;top:0;overflow:visible}}line{{stroke:currentColor;fill:none}}
.c{{position:absolute;box-sizing:border-box;border-radius:50%;border-style:solid}}.t,.f,.cap{{position:absolute;white-space:nowrap;line-height:1}}.t{{transform:translate(-50%,-50%)}}
.cap{{left:96px;top:72px;font-size:52px;font-weight:700}}.rw{{position:absolute;width:132px;height:132px}}
.rg{{position:absolute;inset:0;border-radius:50%;border:4px solid {X};opacity:0;animation:pu 1.6s cubic-bezier(.2,.6,.3,1) infinite}}
@keyframes pu{{0%{{opacity:.55;transform:scale(1)}}100%{{opacity:0;transform:scale(1.9)}}}}</style>"""
o=[]
for i,b in enumerate(S):
 a=f' data-say="{html.escape(b["say"])}"'+(' data-take' if b['take'] else '')+(f' data-sfx="{b["sfx"]}"' if b['sfx'] else '')+(f' data-duration="{b["dur"]}"' if b['dur'] else '')
 if i+1<len(S):a+=f' data-transition="{S[i+1]["tin"]}"'
 gg=b['g'];o.append(f'<section data-slide class="s"{a}>'+(graph(gg,b['f']) if gg else '')+''.join(map(fx,b['fx']))+(f'<div class="cap" data-id="cap">{gg["cap"]}</div>' if gg and gg['cap'] else '')+'</section>')
open('deck.html','w').write(f'<!doctype html><html><head>{css}</head><body><main data-deck data-width="1920" data-height="1080" data-fps="30" data-background="{P}" data-music="calm curious minimal piano, soft and warm">'+'\n'.join(o)+'</main></body></html>')
print(len(S),'keyframes; path',pa,'; words',sum(len(b['say'].split()) for b in S))
