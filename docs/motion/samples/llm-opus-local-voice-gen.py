import copy,math
P,I,G,D,A,L,C='#f2ede3','#1e1c19','#8d8577','#d3cab9','#e4502c','#faf7f1','#e3dbcc'
Q=.6;S={};K=[];cam=[960,540,1]
def wid(s,f):return len(s)*Q*f
def put(i,first=0,**k):
 global S
 S[i]={**S.get(i,{}),**k}
 if first:S={i:S.pop(i),**S}
def T(i,x,y,s,f=64,c=I,a='l',w=400,o=1,**k):put(i,k='t',x=x,y=y,s=s,f=f,c=c,a=a,w=w,o=o,**k)
def B(i,x,y,w,h,bg=C,r=16,o=1,**k):put(i,k='b',x=x,y=y,w=w,h=h,bg=bg,r=r,o=o,**k)
def Pa(i,pts,c=I,sw=5,o=1,cv=0,**k):put(i,k='p',pts=pts,c=c,sw=sw,o=o,cv=cv,dr=1,**k)
def up(ids,**k):
 for i in ids:S[i].update(k)
def rm(*ids):
 for i in ids:S.pop(i,None)
def ids(p,n):return[p+str(j) for j in range(n)]
def kf(say=None,tr='morph 0.9',d=None,take=0,fx=None):
 K.append(dict(S=copy.deepcopy(S),cam=tuple(cam),say=say,tr=tr,d=d,take=take,fx=fx))
 for v in S.values():
  for k in('g','dl','ea'):v.pop(k,None)
def words(p,ws,f,x,y,**k):
 for j,s in enumerate(ws):T(p+str(j),x,y,s,f,**k);x+=(len(s)+1)*Q*f
def chips(ws,f,pad,gap,cx=960):
 cw=[wid(s,f)+2*pad for s in ws];x=cx-(sum(cw)+gap*(len(ws)-1))/2;o=[]
 for w in cw:o.append((x+w/2,w));x+=w+gap
 return o
def fit(n,y=540):z=min(1,1640/(n*Q*104+40));cam[:]=[960 if z==1 else 200+(n*Q*104+40)/2,y,z]
# ---------- 1 hook: the guessing typewriter
F=104;cw=Q*F;x1,y1=200,480;sx=x1+19*cw;mx=sx+2*cw;S1='The cat sat on the'.split()
B('caret',x1,y1-.55*F,10,1.1*F,bg='none',r=0,m=1);kf(d=.7)
words('w',S1,F,x1,y1)
for j in range(5):S['w%d'%j]['dl']=.07*j
up(['caret'],x=sx);Pa('slot',[(sx,y1+.62*F),(sx+4*cw,y1+.62*F)],sw=6,g=1)
kf('Finish this sentence. The cat sat on the...','morph 1.1',take=2)
T('mat',mx,y1,'mat',F,A,'c',600,g=1,ea='expo.out');up(['caret'],x=sx+3.7*cw,ea='expo.out')
kf("Mat. You didn't even have to think.",fx='pop')
Pa('arr',[(mx,y1+330),(mx,y1+100)],A,6,g=1);Pa('arh',[(mx-24,y1+126),(mx,y1+100),(mx+24,y1+126)],A,6,g=1,dl=.3)
T('nw',mx,y1+385,'the next word',48,A,'c',dl=.25);up(ids('w',5),o=.35)
kf('That one skill, guessing the next word,')
T('ttl',x1,y1-250,'large language model',72,I,'l',600,g=1,ea='expo.out')
kf('is the secret behind every large language model.')
# ---------- 2 learning by reading
S.clear();cam[:]=[960,540,3.2];PG=[(c,r) for r in range(5) for c in range(9)]
for c,r in PG:B('pg%d_%d'%(c,r),860+(c-4)*240,410+(r-2)*300,200,260,L,10,bd=2,bx='pg')
kf('How does it learn to guess? By reading.','move-left 0.5 ease=expo.inOut',take=1,fx='whoosh')
cam[:]=[960,540,.85];kf('Books, websites, articles: more than you could read in a thousand lifetimes.','morph 1.4')
rm(*['pg%d_%d'%p for p in PG]);cam[:]=[960,540,1];f2,x2,y2=88,300,430;ex=x2+21*Q*f2;ec=ex+2*Q*f2;e4=4*Q*f2
B('card',160,290,1600,280,L,20,bd=2,g=(860,410,200,260));words('e','The sun rises in the east'.split(),f2,x2,y2,dl=.35)
kf('And as it reads, it plays a simple game.','morph 1.1')
up(['e5'],o=0,y=y2-60);Pa('slot2',[(ex-8,y2+.62*f2),(ex+e4+8,y2+.62*f2)],sw=6,g=1);kf('It hides a word,',d=.6)
T('west',ec,y2,'west',f2,G,'c',g=1,ea='expo.out');kf('makes a guess,',d=.6,fx='click')
Pa('strk',[(ex-14,y2),(ex+e4+14,y2)],A,7,g=1);up(['e5'],o=1,y=y2-100,f=52,a='c',x=ec);kf('and checks the answer.')
KV=[.3,.7,.5,.2,.8,.45,.6,.35,.75,.25,.55,.65];DV=[.12,-.1,.08,.15,-.1,.1,-.08,.13,-.12,.1,-.1,.08]
for j in range(12):B('st%d'%j,407+100*j,685,6,200,D,3,g=1,dl=.04*j);B('sk%d'%j,385+100*j,660+200*(1-KV[j]),50,50,I,99,g=1,dl=.04*j)
kf('Then it nudges its settings,')
for j in range(12):up(['sk%d'%j],y=660+200*(1-KV[j]-DV[j]),dl=.04*j,ea='power3.out')
kf('just a little, to do better next time.',fx='tick')
cam[:]=[960,700,.3];B('field',-3200,-1400,8320,4400,'none',0,o=.6,bx='dots',first=1)
wx,wy,wf=(200-960)/.3+960,(150-540)/.3+700,64/.3
T('bil',wx,wy,'billions',wf,A,'l',600,dl=.4);T('par',wx+9*Q*wf,wy,'of parameters',wf,dl=.4)
kf('These settings are called parameters. Big models have billions.','morph 1.3')
rm('field','bil','par','west','strk');cam[:]=[960,470,1];up(['e5'],y=y2,f=f2,c=A,w=600)
Pa('chk',[(1636,y2),(1668,y2+32),(1728,y2-38)],'#2e8b57',9,g=1,dl=.45)
kf('Play it trillions of times, and the guesses get very good.','morph 1.1',fx='success')
# ---------- 3 inside: tokens
S.clear();cam[:]=[960,540,1];f3=96;R3=chips(S1,f3,26,40);U=['un','believ','able'];yu=720
for j,(c,w) in enumerate(R3):T('t%d'%j,c,420,S1[j],f3,I,'c')
kf("Now, let's look inside.",'zoom-in 0.7 amount=2.5 cut ease=expo.inOut',take=1,fx='whoosh')
for j,(c,w) in enumerate(R3):B('c%d'%j,c-w/2,350,w,140,g=1,dl=.06*j)
kf('First, the text is chopped into tokens.',fx='click')
x=960-wid('unbelievable',f3)/2;B('uc0',x-26,yu-70,wid('unbelievable',f3)+52,140)
for j,s in enumerate(U):T('u%d'%j,x,yu,s,f3);x+=wid(s,f3)
kf('Often whole words. But a long word, like unbelievable,')
RU=chips(U,f3,26,40)
for j,(c,w) in enumerate(RU):up(['u%d'%j],x=c,a='c');B('uc%d'%j,c-w/2,yu-70,w,140,**({'g':1} if j else {}))
kf('gets split into pieces.',fx='snap')
for j,(c,w) in enumerate(R3):T('n%d'%j,c,535,'464 3797 3332 319 262'.split()[j],44,G,'c',dl=.06*j)
for j,(c,w) in enumerate(RU):T('nu%d'%j,c,835,'403 6667 540'.split()[j],44,G,'c',dl=.3+.06*j)
kf('To the model, each token is just a number.')
# ---------- 4 map of meaning
rm(*ids('n',5),*ids('nu',3),*ids('u',3),*ids('uc',3))
MP=[(1190,640),(600,430),(1150,290),(1450,810),(1270,720)]
B('map',120,90,1680,900,L,24,bx='grid',first=1,g=(R3[0][0]-R3[0][1]/2,350,R3[4][0]+R3[4][1]/2-R3[0][0]+R3[0][1]/2,140))
for j,(x,y) in enumerate(MP):up(['c%d'%j],x=x-17,y=y-17,w=34,h=34,r=99,bg=I);up(['t%d'%j],x=x+34,y=y,f=46,a='l')
kf('And each number points to a spot, on a giant map of meaning.','morph 1.2',take=1)
CL=[('dog',470,310),('kitten',640,560),('lion',420,560),('lay',990,200),('stood',1290,190),('ran',1320,370),('a',1080,800),('in',1500,690),('of',1330,880)]
for k,(s,x,y) in enumerate(CL):B('md'+s,x-17,y-17,34,34,I,99,g=1,dl=.05*k);T('ml'+s,x+34,y,s,46,dl=.05*k)
kf('Words that mean similar things sit close together.')
Pa('ring',[(600+310*math.cos(t/20*math.pi+math.pi),440+210*math.sin(t/20*math.pi+math.pi)) for t in range(41)],A,5,g=1)
for s,x,y in CL[3:]:up(['md'+s,'ml'+s],o=.3)
up(['c0','t0','c2','t2','c3','t3','c4','t4'],o=.3);up(['c1'],bg=A);up(['t1'],c=A,w=600)
kf('Cat sits right next to dog and kitten.')
# ---------- 5 attention
rm('map','ring',*['md'+s for s,x,y in CL],*['ml'+s for s,x,y in CL])
S5='The cat sat on the mat because it was soft'.split();f5,y5=54,760;R5=chips(S5,f5,16,22);top=y5-40
for j,(c,w) in enumerate(R5):
 k={} if j<5 else {'dl':.3+.06*(j-5)};B('c%d'%j,c-w/2,top,w,80,C,12,**k);T('t%d'%j,c,y5,S5[j],f5,I,'c',**k)
kf('Now give it a longer sentence.','morph 1.1',take=1)
up(['c7'],bg=A);up(['t7'],c=L,w=600);up([i for j in range(10) if j-7 for i in('c%d'%j,'t%d'%j)],o=.4)
T('att',200,230,'attention',96,I,'l',600,g=1,ea='expo.out');kf('Here comes the clever part: attention.')
ix=R5[7][0];arc=lambda c,k,cl,sw,**a:Pa(k,[(ix,top),((ix+c)/2,top-.5*abs(c-ix)-60),(c,top)],cl,sw,cv=1,g=1,**a)
for r,j in enumerate(sorted([j for j in range(10) if j-7],key=lambda j:abs(R5[j][0]-ix))):arc(R5[j][0],'a%d'%j,'#9b9384',4,dl=.05*r);up(['c%d'%j,'t%d'%j],o=.75)
kf('Each word looks at the others, to work out its meaning.',fx='swoosh-soft')
arc(R5[5][0],'am',A,10);up(ids('a',10)[:7]+ids('a',10)[8:],o=.25);up(['c5'],bg='#f5c6b5',o=1);up(['t5'],o=1,w=600)
up([i for j in range(10) if j not in(5,7) for i in('c%d'%j,'t%d'%j)],o=.35);kf('And for it, the strongest link is mat.',fx='ding')
# ---------- 6 layers
rm('att','am',*ids('a',10));cam[:]=[960,160,.7];up(ids('c',10),o=1,bg=C);up(ids('t',10),o=1,c=I,w=400)
rx=R5[0][0]-R5[0][1]/2-30;rw=R5[9][0]+R5[9][1]/2+30-rx;pl=lambda k,**a:B('pl%d'%k,rx,y5-60-150*(k+1),rw,100,L,18,bd=2,bx='pl',g=(rx,top,rw,80),**a)
pl(0);kf('This happens again and again,','morph 1.2',d=.4)
for k in range(1,8):pl(k,dl=.07*(k-1))
kf('through dozens of layers, each one sharpening the meaning.',fx='rise')
# ---------- 7 prediction
rm(*ids('pl',8),*ids('c',10),*['t%d'%j for j in range(5,10)]);cam[:]=[960,540,1];B('panel',120,70,1680,940,L,18,bd=2,g=(rx,y5-1260,rw,100))
f7,yt=64,190;sx3=220+19*Q*f7;words('t',S1,f7,220,yt,a='l');CA=[('mat',41),('floor',17),('sofa',11),('bed',8),('roof',3)]
Pa('slot3',[(sx3,yt+.62*f7),(sx3+4*Q*f7,yt+.62*f7)],sw=5,g=1,dl=.3)
for i,(s,p) in enumerate(CA):T('k'+s,600,370+115*i,s,56,I,'r',dl=.35+.05*i)
kf('At the top, it scores every possible next word.','morph 1.1',take=1)
for i,(s,p) in enumerate(CA):y=370+115*i;B('b'+s,640,y-30,p*22,60,A if i==0 else D,8,g='w',dl=.08*i,ea='expo.out');T('p'+s,664+p*22,y,'%d%%'%p,44,G,dl=.08*i+.15)
kf('Mat is likely. Floor, less so. Roof, hardly at all.',fx='tick')
up(['kmat'],x=sx3+2*Q*f7,y=yt,a='c',c=A,w=600);up([p+s for s,_ in CA for p in 'kbp' if p+s!='kmat'],o=.3)
kf('It picks one, usually a likely one,',fx='pop')
# ---------- 8 the loop
rm('panel','slot3',*[p+s for s,_ in CA for p in 'kbp' if p+s!='kmat']);words('t',S1,F,x1,y1,a='l');fit(36)
up(['kmat'],x=x1+19*cw,y=y1,a='l',f=F);B('caret',x1+22.4*cw,y1-.55*F,10,1.1*F,bg='none',r=0,m=1,g=1)
kf('adds it to the text,','morph 1.0',d=.6)
n=23
for s,say,fx in[('and','and does it all again, for the next word.','type'),('purred','One token at a time.',0),('.',"That's how every answer gets written.",0)]:
 up([i for i in S if S[i]['k']=='t'],c=I);T('n'+(s.strip('.') or 'dot'),x1+n*cw,y1,s,F,A,'l',600,g=1,ea='expo.out')
 e=n+len(s);n=e+(s!='purred');up(['caret'],x=x1+(e+.4)*cw,ea='expo.out');kf(say,'morph 0.6',fx=fx or None)
# ---------- 9 payoff
S.clear();cam[:]=[960,540,1];T('lu',200,380,'look up facts',120,G,'l',600)
kf("So a language model doesn't",'zoom-out 0.7 amount=2 cut ease=expo.inOut',take=1,fx='swoosh-soft')
Pa('lus',[(180,386),(1156,386)],A,10,g=1);kf('look facts up.')
T('pr',200,660,'predicts',180,A,'l',600,g=1,ea='expo.out');up(['lu','lus'],o=.3);kf("It predicts what's likely to come next.")
rm('lu','lus');up(['pr'],y=250,f=110);T('br',200,520,'brilliant,',130,I,'l',600);kf("That's why it can be brilliant,")
T('cwr',200,770,'confidently wrong.',130,A,'l',600,g=1,ea='expo.out');up(['pr'],c=G);up(['br'],o=.45)
kf('and sometimes, confidently wrong.')
S.clear();words('w',S1+['mat','and','purred.'],F,x1,y1);sz=x1+35*cw;fit(39)
Pa('slot',[(sz,y1+.62*F),(sz+4*cw,y1+.62*F)],A,6);B('caret',sz,y1-.55*F,10,1.1*F,bg='none',r=0,m=1)
kf('Next word. Again, and again.','fade 0.7',d=3.5)
# ---------- grow-from states, render
for n in range(1,len(K)):
 a,b=K[n-1]['S'],K[n]['S']
 for i,v in b.items():
  g=v.get('g')
  if g is None or i in a:continue
  u={k:v[k] for k in v if k not in('g','dl','ea')};u['o']=0
  if v['k']=='p':u.update(dr=0,o=v['o'])
  elif v['k']=='t':u.update(f=6,a='c',x=v['x']+{'l':.5,'c':0,'r':-.5}[v['a']]*wid(v['s'],v['f']))
  elif g=='w':u['w']=0
  else:gb=g if type(g)==tuple else(v['x']+v['w']/2,v['y']+v['h']/2);u.update(x=gb[0],y=gb[1],w=(gb+(0,0))[2],h=(gb+(0,0))[3])
  a[i]=u
def bx(t,z):
 if t=='pg':return'background:repeating-linear-gradient(%s 0 %.1fpx,transparent 0 %.1fpx) content-box,%s;padding:%.1fpx'%(D,7*z,22*z,L,26*z)
 if t=='pl':return'background:repeating-linear-gradient(90deg,%s 0 %.1fpx,transparent 0 %.1fpx) content-box,%s;padding:%.1fpx'%(C,120*z,150*z,L,22*z)
 if t=='grid':g='#e9e2d5 0 %.1fpx,transparent 0 %.1fpx'%(2*z,80*z);return'background:repeating-linear-gradient(%s),repeating-linear-gradient(90deg,%s),%s'%(g,g,L)
 return'background:radial-gradient(circle,%s 0 %.1fpx,transparent %.1fpx) 0 0/%.1fpx %.1fpx'%(G,20*z,21*z,100*z,110*z)
def R(i,v,cm):
 cx,cy,z=cm;X=lambda x:(x-cx)*z+960;Y=lambda y:(y-cy)*z+540
 ex=''.join(' data-%s="%s"'%(n,v[k]) for k,n in(('dl','delay'),('ea','ease')) if k in v);o=';opacity:%g'%v['o']
 if v['k']=='t':
  f=v['f']*z;x=X(v['x'])-{'l':0,'c':.5,'r':1}[v['a']]*wid(v['s'],f)
  return'<div data-id="%s" class="t"%s style="left:%.1fpx;top:%.1fpx;font-size:%.2fpx;color:%s;font-weight:%d%s">%s</div>'%(i,ex,x,Y(v['y'])-f/2,f,v['c'],v['w'],o,v['s'])
 if v['k']=='b':
  st='left:%.1fpx;top:%.1fpx;width:%.1fpx;height:%.1fpx;border-radius:%.1fpx;'%(X(v['x']),Y(v['y']),v['w']*z,v['h']*z,min(v['r'],v['w']/2,v['h']/2)*z)
  st+=bx(v['bx'],z) if 'bx' in v else 'background:'+v['bg']
  if 'bd' in v:st+=';border:%.1fpx solid %s'%(v['bd']*z,D)
  return'<div data-id="%s"%s%s style="%s%s">%s</div>'%(i,ex,' data-media' if v.get('m') else '',st,o,'<i class="k"></i>' if v.get('m') else '')
 p=[(X(x),Y(y)) for x,y in v['pts']]
 d='M%.1f %.1f'%p[0]+(' Q%.1f %.1f %.1f %.1f'%(p[1]+p[2]) if v['cv'] else''.join(' L%.1f %.1f'%q for q in p[1:]))
 return'<path data-id="%s"%s d="%s" stroke="%s" stroke-width="%.1f" fill="none" data-draw="%g" style="opacity:%g"/>'%(i,ex,d,v['c'],v['sw']*z,v['dr'],v['o'])
out=[];nw=0
for n,k in enumerate(K):
 at=''.join(' %s="%s"'%(a,b) for a,b in(('data-say',k['say']),('data-duration',k['d']),('data-sfx',k['fx']),('data-transition',n+1<len(K) and K[n+1]['tr'])) if b)+(' data-take' if k['take']>1 else '')
 nw+=len((k['say'] or '').split());el=lambda t:''.join(R(i,v,k['cam']) for i,v in k['S'].items() if v['k']==t)
 out.append('<section data-slide class="s"%s>%s%s<svg class="v" viewBox="0 0 1920 1080">%s</svg></section>'%(at,el('b'),el('t'),el('p')))
css='.s *{position:absolute;margin:0}.t{white-space:nowrap;line-height:1;font-family:"IBM Plex Mono",monospace}.v{left:0;top:0;width:1920px;height:1080px}.k{inset:0;background:%s;animation:bl 1.06s steps(1) infinite}@keyframes bl{50%%{opacity:0}}'%A
open('deck.html','w').write('<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="fonts/fonts.css"><style>%s</style></head><body><main data-deck data-width="1920" data-height="1080" data-fps="30" data-background="%s" data-voice="af_heart" data-music="soft warm curious piano, light and gentle">\n%s\n</main></body></html>'%(css,P,'\n'.join(out)))
print('%d keyframes, %d spoken words'%(len(K),nw))
