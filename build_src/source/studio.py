import bpy,math,random,os,sys
import numpy as np
from math import sin,cos,pi,sqrt
from mathutils import Vector as V, Euler
from functools import lru_cache
bpy.ops.wm.read_factory_settings(use_empty=True)
root=os.path.dirname(os.path.abspath(__file__))
random.seed(884)
R=random.uniform
pick=random.choice
tau=pi*2
@lru_cache(None)
def rgb(c):
    return tuple((v/255)**2.2 for v in bytes.fromhex(c))
def tint(c,k):
    return tuple(min(1,x*k) for x in (rgb(c) if isinstance(c,str) else c))
def xyz(v):return v[0],-v[2],v[1]
def start():
    global verts,faces,colors,smooth
    verts=[];faces=[];colors=[];smooth=[]
start()
mat=bpy.data.materials.new('Mineral pigments')
mat.use_nodes=True
attr=mat.node_tree.nodes.new('ShaderNodeVertexColor')
attr.layer_name='Color'
bs=mat.node_tree.nodes.get('Principled BSDF')
bs.inputs['Roughness'].default_value=.83
mat.node_tree.links.new(attr.outputs[0],bs.inputs['Base Color'])
def finish(name,p=(0,0,0),parent=None):
    if verts:
        mesh=bpy.data.meshes.new(name)
        mesh.from_pydata(verts,[],faces)
        mesh.polygons.foreach_set('use_smooth',smooth)
        col=mesh.color_attributes.new(name='Color',type='FLOAT_COLOR',domain='POINT')
        col.data.foreach_set('color',np.array(colors,dtype='f').ravel())
        mesh.materials.append(mat)
        mesh.update()
    else:mesh=None
    ob=bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(ob)
    ob.location=xyz(p)
    ob.parent=parent
    start()
    return ob
def vert(v,c):
    verts.append(xyz(v));colors.append((*(rgb(c) if isinstance(c,str) else c),1))
    return len(verts)-1
def face(ids,sm=False):
    faces.append(ids);smooth.append(sm)
def poly(vs,c):
    face(tuple(vert(v,c) for v in vs))
def box(p,s,c,rot=(0,0,0)):
    m=Euler(rot).to_matrix()
    ids=[vert(m@V((s[0]*x/2,s[1]*y/2,s[2]*z/2))+V(p),c) for x in (-1,1) for y in (-1,1) for z in (-1,1)]
    for f in [(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(1,5,7,3),(0,2,6,4)]:face(tuple(ids[i] for i in f))
def link(a,b,sm):
    for i in range(len(a)):face((a[i-1],b[i-1],b[i],a[i]),sm)
def tube(a,b,r,c,end=None,n=10,sm=True):
    d=V(b)-V(a)
    u=d.orthogonal().normalized()
    v=u.cross(d).normalized()
    if end is None:end=r
    ring=lambda p,w:[vert(V(p)+w*(u*cos(i*tau/n)+v*sin(i*tau/n)),c) for i in range(n)]
    l=ring(a,r);h=ring(b,end)
    link(l,h,sm);face(l);face(h[::-1])
def lathe(rows,c,n=20,sm=True,p=(0,0,0),rot=(0,0,0),noise=0):
    m=Euler(rot).to_matrix()
    prev=None
    for y,rx,rz,*extra in rows:
        ids=[]
        for i in range(n):
            a=tau*i/n
            k=1+R(-noise,noise) if noise else 1
            vs=V((rx*cos(a)*k,y,rz*sin(a)*k))
            ids.append(vert(m@vs+V(p),extra[0] if extra else c))
        if prev:link(prev,ids,sm)
        else:face(ids)
        prev=ids
    face(prev[::-1])
def ball(p,s,c,n=12,q=8,rot=(0,0,0),sm=True,noise=0,shade=.26):
    rows=[]
    for j in range(q+1):
        a=pi*(j/q-.5)*.997
        rows.append((s[1]*sin(a),s[0]*cos(a),s[2]*cos(a),tint(c,1+shade*sin(a))))
    lathe(rows,c,n,sm,p,rot,noise)
def hoop(p,rx,ry,r,c,plane='xy',n=44):
    prev=None
    for i in range(n+1):
        a=tau*i/n
        ids=[]
        for j in range(8):
            b=tau*j/8
            x=(rx+r*cos(b))*cos(a);y=(ry+r*cos(b))*sin(a);z=r*sin(b)
            ids.append(vert(V(p)+V((x,y,z) if plane=='xy' else (x,z,-y)),c))
        if prev:link(prev,ids,True)
        prev=ids
def stroke(ps,r,c,n=7):
    for a,b in zip(ps,ps[1:]):tube(a,b,r,c,n=n)

# Floating terrace
gold='ffbd59';ivory='fff5de';ink='182238';wood='913939';jade='14666b'
box((0,-.29,0),(13,.49,19.2),ink)
for i in range(77):
    z=-9.5+i*.25
    box((0,-.06,z),(12.95,.095,.244),pick(['b95f48','ac574a','bd664c','b15a49','c36e50']))
box((0,-.017,0),(8.52,.035,15.64),'164856')
for w,d in [(8.36,15.48),(8.18,15.30)]:
    for sign in [-1,1]:
        box((sign*w/2,.002,0),(.018,.004,d),gold)
        box((0,.002,sign*d/2),(w,.004,.018),gold)
finish('Terrace')
box((0,.002,0),(7.94,.006,15.06),'208789')
box((0,.006,0),(6.12,.003,13.42),'279e93')
box((0,.008,0),(5.18,.002,13.4),'36b1a0')
for s in (-1,1):
    for x in (2.59,3.05):
        box((s*x,.011,0),(.04,.004,13.44),ivory)
    for z in (1.98,5.94,6.7):box((0,.011,s*z),(6.13,.004,.04),ivory)
    box((0,.011,s*4.34),(.039,.004,4.72),ivory)
finish('Court')
# Net 
for i in range(101):
    x=-3.05+i*.061
    box((x,1.16,x*0),(.006,.736,.007),'183341')
for i in range(13):box((0,.79+.061*i,0),(6.1,.006,.007),'183341')
finish('MeshNet')
for s in [-1,1]:
    x=3.1*s
    box((x,.04,0),(.22,.06,.51),ink)
    box((x,.086,0),(.145,.045,.32),gold)
    tube((x,.09,0),(x,1.63,0),.048,ink)
    for y in (.16,1.5,1.615):tube((x,y,0),(x,y+.037,0),.054,gold)
    box((x,.56,0),(.136,.78,.143),jade)
    for y in [.35,.52,.69]:box((x,y,.074),(.09,.035,.005),gold,(0,0,.35))
    box((s*3.036,1.16,0),(.035,.74,.019),ivory)
box((0,1.535,0),(6.18,.05,.026),ivory)
box((0,.79,0),(6.18,.014,.018),'e5c996')
finish('Posts')
# Lacquer and gilded railings
def rail(x,z,L,horizontal):
    def pt(a,y):return (x+a,y,z) if horizontal else (x,y,z+a)
    for y,w,c in [(.12,.18,wood),(.49,.06,'ba4935'),(.69,.1,'ac3432'),(.752,.033,gold)]:
        box(pt(0,y),(L,w,w) if horizontal else (w,w,L),c)
    for i in range(int(L*4)):
        box(pt(-L/2+(i+.5)*.25,.343),(.043,.51,.043),'9f3531')
    for i in range(round(L/1.5)+1):
        a=L*(i/round(L/1.5)-.5)
        box(pt(a,.47),(.16,.94,.16),wood)
        box(pt(a,.88),(.182,.064,.182),gold)
        ball(pt(a,1),(.09,.125,.09),gold,8,5)
rail(0,-9.28,12,True)
for s in (-1,1):rail(6.08*s,0,18.6,False)
finish('Vermilion')

# Mountain silhouettes and distant pines
def ridge(z,base,amp,col,haze,seed):
    prev=None
    for i in range(881):
        x=(i-440)*.15
        y=base+amp*(.54*sin(x*.32+seed)+.28*sin(x*.77+seed)+.11*sin(x*1.39)+.09*sin(x*2.05+seed)+R(-.054,.054)+.33*abs(x/20))
        ids=[vert((x,y,z),col),vert((x,-16,z),haze)]
        if prev:face((prev[1],ids[1],ids[0],prev[0]))
        if i%2==0 and seed>4:
            w=R(.08,.23)
            poly([(x-w,y-.31,z+.02),(x+w,y-.31,z+.02),(x,y+R(.03,.6),z+.02)],col)
        prev=ids
ridge(-55,6,4.3,'e69b91','ffd499',2)
ridge(-42,4.6,3.85,'bd748b','ffb988',3)
ridge(-31,2.9,2.9,'905b85','ffad83',6)
ridge(-24,1.5,2.4,'574671','fa9489',10)
finish('Mountains')
# Temple roof with sweeping corners
def pagoda(x,z,base,w,count,scale=1):
    roof='282943';trim='b25545'
    for tier in range(count):
        y=base+scale*1.68*tier
        a=w*(1-tier*.091)
        box((x,y-.86*scale,z),(a*1.06,1.64*scale,a*1.06),wood)
        for j in range(-3,4):
            for side in (0,1):
                d=j*.145*a
                p=(x+d,y-.63*scale,z+a*.539) if side==0 else (x+(1 if x<0 else -1)*a*.539,y-.63*scale,z+d)
                box(p,(a*.098,.66*scale,.052) if side==0 else (.052,.66*scale,a*.098),pick(['ffad58','ffdb7d','ff8846']))
        for j in (-1,1):
            box((x+j*a*.55,y-.6*scale,z+a*.56),(.09,1.26*scale,.09),gold)
        box((x,y-.164*scale,z),(1.43*a,.23*scale,1.43*a),trim)
        box((x,y-.05*scale,z),(1.59*a,.08*scale,1.59*a),gold)
        for side in range(4):
            def pt(t,k):
                u=t*a*k;v=a*k
                X,Z=[(u,v),(v,-u),(-u,-v),(-v,u)][side]
                height=.92*(1-k)**2+.34*abs(t)**4*k**3
                return V((x+X,y+height*scale,z+Z))
            for j in range(16):
                t=j/8-1
                for k,l in [(1,.7),(.7,.25),(.25,.001)]:
                    poly([pt(t,k),pt(t+.125,k),pt(t+.125,l),pt(t,l)],pick([roof,'31324a','343049']))
                tube(pt(t,1),pt(t+.125,1),.043*scale,'57334a',n=5)
                tube(pt(t,1)+V((0,-.04*scale,0)),pt(t+.125,1)+V((0,-.04*scale,0)),.018*scale,gold,n=5)
            stroke([pt(0,.001),pt(1,.6),pt(1,.88),pt(1,1.05)+V((0,.12,0))],.068*scale,roof)
            ball(pt(1,.984)+V((0,-.16,0)),(.077,.136,.077),gold,8,4)
    tube((x,y+.63*scale,z),(x,y+2.39*scale,z),.096*scale,roof,.015)
    for k in range(6):ball((x,y+scale*(.92+k*.21),z),(.17*scale,.076*scale,.17*scale),gold,9,4)
pagoda(-8.6,-15,-1.86,3.16,5,.96)
pagoda(10.5,-17,-2.1,3.6,4,1.14)
pagoda(-18,-26,-1.32,2.44,4,.77)
pagoda(-4.25,-21,-1.92,2.59,4,.81)
pagoda(17,-9,-2,4.4,4,1.17)
finish('Temple')
# Sculpted flowering cherry trees
def sakura(x,y,z,k):
    bark='452440'
    def P(u,v,w):return V((x+u*k,y+v*k,z+w*k))
    A=P(0,0,0);B=P(.34,1.74,0);C=P(-.13,3.03,.27)
    tube(A,B,.42*k,bark,.269*k,8,False);tube(B,C,.289*k,bark,.19*k,8,False)
    for i in range(12):
        a=i*2.4
        r=R(1.45,2.95)
        end=P(r*cos(a),R(3.85,5.23)-r*.29,r*sin(a))
        mid=(B if i%3==0 else C)*.55+end*.45-V((0,.41*k,0))
        tube(B if i%3==0 else C,mid,.15*k,bark,.091*k,6,False)
        tube(mid,end,.093*k,bark,.042*k,6,False)
        for j in range(3):
            p=end+V((R(-.91,.91),R(-.15,.57),R(-.79,.79)))*k
            tube(mid,p,.046*k,bark,.016*k,5,False)
            size=R(.67,1.21)*k
            ball(p,(size,.68*size,size*.87),pick(['f58194','ffacac','df587d','ff98aa','ffb7ae']),8,5,sm=False,noise=.32,shade=.62)
            for m in range(8):
                b=R(0,tau)
                q=p+V((cos(b)*.94,R(-.53,.69),sin(b)*.86))*size
                h=R(.06,.177)*size
                ball(q,(h,h*.74,h),pick(['ffc2bf','ff8fa9','ffdec4','fc6e8e']),5,3,sm=False,noise=.3)
            state=random.getstate()
            for m in range(66):
                a=R(0,tau);b=R(-1.26,1.17)
                q=p+V((cos(a)*cos(b),.675*sin(b),sin(a)*.9*cos(b)))*size*R(.87,1.24)
                h=R(.03,.105)*size
                cc=pick(['ffb4ae','ff6e8e','ff939e','ffb5b5','ffc7c7'])
                u=V((h,0,0));v=V((0,h*.69,-h*.58))
                poly([q-u,q-v,q+u*.71,q+v*.79],cc)
                poly([q-u*.7-v*.31,q+u*.4-v*.67,q+u*.65+v*.5,q-u*.11+v],cc)
            random.setstate(state)
for i,(x,z,k) in enumerate([(-6.45,2,1.27),(7.28,1.3,1.21),(-7.1,-5.1,.86),(7.2,-6.4,.83),(-10,-11,1.5),(11,-11,1.49)]):
    sakura(x,-.22,z,k)
    finish('Cherry'+str(i))
# Lanterns and cords
def lantern(x,y,z,s):
    lathe([(-.36,.1,.1),(-.33,.19,.19),(-.23,.254,.254,'ff6843'),(0,.29,.29,'ffbf59'),(.23,.254,.254,'ff8743'),(.33,.19,.19),(.36,.1,.1)],'eb3425',12,False,(x,y,z),(0,0,0))
    # apply local scale through wrapper below
    for h in (-.35,.35):tube((x,y+h-.04,z),(x,y+h+.04,z),.134,ink)
    tube((x,y-.39,z),(x,y-.62,z),.028,gold,.046)
for s in (-1,1):
    for z in (4,-2,-8.6):
        x=s*5.16
        tube((x,0,z),(x,3.86,z),.078,wood,.048)
        box((x,3.55,z),(1.1,.081,.092),ink)
        for h in (.2,3.47,3.81):tube((x,h,z),(x,h+.055,z),.094,gold)
        lantern(x-s*.39,3.1,z,1)
    for j in range(2):
        def cord(i):
            t=i/16
            return (s*5.16,3.78-.54*sin(pi*t),4-6*j-(6+.6*j)*t)
        stroke([cord(i) for i in range(17)],.017,ink)
        for i in [4,8,12]:
            x,y,z=cord(i)
            lantern(x,y-.381,z,1)
    for z in [-7.5,-4,.13,3,6]:
        x=s*4.76
        box((x,.12,z),(.47,.21,.47),ink)
        box((x,.525,z),(.304,.65,.304),'ffcf77')
        for a in (-.158,.158):
            for b in (-.158,.158):box((x+a,.543,z+b),(.027,.66,.027),wood)
        for h in (.26,.79):box((x,h,z),(.38,.072,.38),wood)
        box((x,.902,z),(.51,.11,.51),ink)
        ball((x,1.012,z),(.074,.104,.074),gold)
finish('Lanterns')
# Bird motifs and petals
for j in range(22):
    x=R(-20,20); y=R(5.32,10.56);z=R(-36,-24);w=R(.15,.37)
    for s in [-1,1]:
        poly([(x,y,z),(x+s*w,y+w*R(.32,.87),z),(x+s*w*.35,y+w*.35,z)],'663652')
finish('Swifts')
def petal(x,y,z,s,a,c):
    poly([(x+u*s*cos(a)-v*s*sin(a),y,z+v*s*cos(a)+u*s*sin(a)) for u,v in [(-1,0),(-.3,.46),(.61,.45),(1,0),(.47,-.49),(-.4,-.41)]],c)
for i in range(1300):
    x=R(1.82 if random.random()<.29 else 3.4,6)*pick([-1,1])
    petal(x,.017,R(-8.7,8.1),R(.018,.061),R(0,tau),pick(['ffb6af','f26d86','ffdeca']))
finish('Fallen')
petal(0,0,0,.051,0,'ffa5ab')
finish('Blossom',(0,-4,0))

# Articulated players. Pivots in local game space, metres.
def athlete(tag,team,light,dark,female):
    rootob=finish(tag,(-.87 if not female else .82,0,4.64 if not female else -4.54))
    skin='ffb883';hair='452037' if female else '192039'
    shorts='252344' if female else 'f5f1dd'
    lathe([(-.093,.177,.127),(.028,.18,.132),(.23,.207,.145),(.375,.25,.147),(.45,.18,.132),(.486,.083,.084)],team)
    for h in [.015,.049]:
        lathe([(h,.184,.137),(h+.016,.186,.137)],light)
    tube((0,.424,0),(0,.59,0),.091,skin)
    tube((0,.456,0),(0,.49,0),.125,dark,.098)
    for s in (-1,1):
        stroke([(s*.062,.465,.097),(s*.153,.426,.104),(s*.242,.389,.085)],.021,ivory)
        stroke([(s*.17,.062,.054),(s*.145,.155,.09),(s*.173,.245,.094)],.018,dark)
        stroke([(s*.178,.072,.05),(s*.175,.172,.076),(s*.196,.256,.069)],.01,light)
    for j in range(3):
        for s in [-1,1]:
            stroke([(0,.312-j*.023,-.15),(s*(.14-j*.021),.388-j*.029,-.129)],.009,ivory)
    # Jersey number
    stroke([(-.074,.163,.137),(-.074,.293,.149),(-.012,.293,.151),(-.012,.163,.14),(-.074,.163,.137)],.012,ivory)
    stroke([(.016,.293,.151),(.089,.293,.145),(.035,.156,.14)],.013,ivory)
    for i in range(5):box(((i-2)*.035,.356,.15),(.023,.021,.006),light)
    lathe([(-.113,.197,.158),(-.032,.196,.15),(.002,.182,.135)],shorts)
    if female:lathe([(-.183,.271,.194,'412748'),(-.155,.258,.193,light),(-.14,.252,.19),(-.021,.194,.15)],shorts,20,False)
    body=finish(tag+'Body',(0,.823,0),rootob)
    ball((0,.168,-.019),(.256,.262,.25),skin,24,16)
    for s in (-1,1):
        ball((s*.246,.148,.002),(.046,.064,.046),skin)
        ball((s*.099,.136,-.245),(.035,.055,.021),ink)
        ball((s*.105,.158,-.262),(.012,.016,.007),'ffffff',8,6)
        tube((s*.068,.209,-.253),(s*.145,.221,-.224),.012,hair)
        ball((s*.158,.08,-.199),(.041,.018,.014),'fa8771',rot=(0,-.56*s,0))
    stroke([(-.036,.035,-.232),(0,.027,-.234),(.036,.036,-.232)],.006,'92353e')
    ball((0,.266,.044),(.288,.263,.267),hair,24,14)
    ball((0,.161,.132),(.253,.181,.148),hair,18,10)
    for i in range(16):
        a=i*tau/16
        x=cos(a);z=sin(a)
        ball((.225*x,.266+.044*z*-1,.207*z+.018),(.071,.148,.076),hair,10,6,(z*.39,0,x*-.37))
    lathe([(.201,.302,.314),(.217,.313,.326,light),(.274,.317,.334,light),(.289,.311,.329)],team,32,True,(0,0,.013))
    for j in range(11):
        a=j*tau/11
        ball((.168*sin(a),.41+R(-.032,.033),.17*cos(a)),(.099,R(.114,.164),.097),pick([hair,hair,'602338' if female else '232945']),12,8,(.51*cos(a),0,-.55*sin(a)))
    for j in [-1,0,1]:ball((.069*j,.49,.016),(.09,.125,.097),hair,12,7,(-.13,0,.6))
    if female:
        ball((0,.443,.252),(.093,.102,.106),gold)
        ball((0,.445,.374),(.141,.165,.17),hair)
        ball((0,.303,.475),(.115,.229,.137),hair,rot=(-.4,0,.27))
    else:
        for j in (0,1):box((-.219-j*.041,.189,.263),(.069,.22,.017),light,(.51,-.29,-.53-j*.46))
    head=finish(tag+'Head',(0,.514,-.022),body)
    for s,S in [(-1,'L'),(1,'R')]:
        tube((0,0,0),(0,-.364,0),.099,skin,.072)
        if not female:
            lathe([(-.217,.121,.131),(-.197,.124,.132,team),(-.185,.124,.131),(-.043,.112,.139),(0,.089,.115)],shorts,16)
            box((.112*s,-.134,0),(.023,.132,.054),team)
        ball((0,-.357,0),(.074,.077,.081),skin)
        thigh=finish(tag+S+'Hip',(.102*s,-.014,0),body)
        lathe([(-.375,.056,.057),(-.236,.06,.064),(-.13,.077,.084),(0,.069,.071)],skin,14)
        for h,k,c in [(-.369,-.184,ivory),(-.222,-.198,team),(-.255,-.242,dark)]:
            tube((0,h,0),(0,k,0),.074,c,.078)
        calf=finish(tag+S+'Knee',(0,-.357,0),thigh)
        ball((0,-.02,-.044),(.094,.078,.164),ivory,16,8)
        ball((0,-.061,-.053),(.097,.037,.173),dark,16,8)
        ball((0,-.041,-.053),(.098,.029,.174),light,16,8)
        box((0,-.002,.101),(.122,.051,.027),team)
        for j in (-1,0,1):box((0,.031,-.085+j*.03),(.126,.016,.014),team)
        finish(tag+S+'Foot',(0,-.361,0),calf)
        ball((0,0,0),(.083,.085,.084),team)
        tube((0,0,0),(0,-.292,0),.068,skin,.055)
        tube((0,.01,0),(0,-.159,0),.081,team,.089)
        tube((0,-.121,0),(0,-.148,0),.089,light,.091)
        tube((0,-.155,0),(0,-.169,0),.09,ivory)
        ball((0,-.292,0),(.056,.057,.055),skin)
        arm=finish(tag+S+'Arm',(s*.233,.395,0),body)
        tube((0,0,0),(0,-.247,0),.056,skin,.041)
        tube((0,-.167,0),(0,-.24,0),.052,team)
        tube((0,-.204,0),(0,-.22,0),.053,light)
        ball((0,-.273,0),(.063,.082,.063),skin)
        elbow=finish(tag+S+'Elbow',(0,-.292,0),arm)
        if s>0:
            tube((0,-.089,0),(0,.09,0),.024,dark)
            tube((0,-.104,0),(0,-.084,0),.03,gold)
            tube((0,.09,0),(0,.422,0),.009,ink)
            tube((0,.125,0),(0,.183,0),.011,light)
            hoop((0,.584,0),.139,.182,.015,ink)
            hoop((0,.584,.003),.141,.182,.011,light)
            hoop((0,.584,0),.125,.17,.005,ivory)
            for i in range(-8,9):
                h=sqrt(1-(i/9)**2)
                tube((.0144*i,.584-.17*h,0),(.0144*i,.584+.17*h,0),.00155,ivory,n=5)
                tube((-.127*h,.584+.0189*i,0),(.127*h,.584+.0189*i,0),.00155,ivory,n=5)
            finish(tag+'Bat',(0,-.27,0),elbow)
    return rootob
hero=athlete('Kai','08547a','37f1da','10243f',False)
cpu=athlete('Rin','e83638','ffad3e','821b3b',True)
cpu.rotation_euler.z=pi
# Feathered shuttle
ball((0,-.019,0),(.036,.036,.036),ivory)
tube((0,-.008,0),(0,.012,0),.036,'ff6b31')
for j in range(14):
    a=j*tau/14
    tube((.029*cos(a),0,.029*sin(a)),(.072*cos(a),.15,.072*sin(a)),.0025,ivory,n=5)
    ball((.062*cos(a),.117,.062*sin(a)),(.019,.047,.009),'ffffef',7,5,(.252,-a-pi/2,0))
hoop((0,.051,0),.044,.044,.004,ivory,'xz')
finish('Birdie',(-.9,1.21,4.19))
# Game markers
hoop((0,0,0),.484,.484,.012,'ffffff','xz')
finish('Halo',(0,-5,0))
ball((0,0,0),(.021,.035,.021),'fff5c4',6,4)
finish('Spark',(0,-5,0))

# Panoramic sky painted procedurally in Blender
def paint():
    W,H=3072,1280
    y,x=np.mgrid[-30:50:complex(H),-96:96:complex(W)].astype('f')
    stops=[(-30,'ffa785'),(1,'ffb27c'),(7,'ffc180'),(11,'ff9976'),(17,'e77785'),(24,'996199'),(35,'575797'),(50,'384378')]
    A=np.stack([np.interp(y,[h for h,c in stops],[bytes.fromhex(c)[j] for h,c in stops]) for j in range(3)],axis=2).astype('f')
    rng=np.random.default_rng(7)
    def noise(X,Y):
        p=rng.random((256,256),dtype='f')
        u=x/X;v=y/Y
        i=np.floor(u).astype('i');j=np.floor(v).astype('i')
        a=(u-i).astype('f');b=(v-j).astype('f')
        return (p[j%256,i%256]*(1-a)+p[j%256,(i+1)%256]*a)*(1-b)+(p[(j+1)%256,i%256]*(1-a)+p[(j+1)%256,(i+1)%256]*a)*b
    field=sum(noise(15/2**i,3.3/2**i)*.57**i for i in range(6))
    def layer(m,c):
        a=m[:,:,None]
        A[:]=A*(1-a)+np.array(c,dtype='f')*a
    layer(np.clip((field-1.18)*11,0,.36),[255,185,135])
    layer(np.clip((field-1.25)*18,0,.62),[255,212,152])
    layer(np.clip((field-1.31)*13,0,.85),[242,128,115])
    layer(np.clip((field-1.46)*5,0,.64),[192,86,117])
    r=np.hypot(x-8.28,y-10.06)
    A+=np.exp(-r[:,:,None]/11)*np.array([96,57,5])
    layer(np.exp(-r*.24)*.97,[255,233,149])
    layer(np.clip((3.08-r)*15,0,1),[255,255,220])
    A+=rng.normal(0,1.05,(H,W,1))
    def save(arr,name):
        h,w=arr.shape[:2]
        im=bpy.data.images.new(name,w,h,alpha=True)
        im.pixels.foreach_set(np.ascontiguousarray(arr,dtype='f').ravel())
        im.filepath_raw=os.path.join(root,name+'.png');im.file_format='PNG';im.save();im.pack()
    save(np.dstack((np.clip(A/255,0,1),np.ones((H,W)))),'Dusk')
    g,f=np.mgrid[-1:1:128j,-1:1:128j]
    save(np.dstack((np.ones((128,128,3)),np.maximum(1-g*g-f*f,0)**2)),'Soft')
    # A seamless hardcourt grain
    g=rng.normal(.91,.038,(512,512)).clip(.78,1)
    save(np.dstack((g,g,g,np.ones_like(g))),'Grip')
paint()
def plane(name,verts2,im):
    poly(verts2,'ffffff')
    ob=finish(name)
    m=ob.data;uv=m.uv_layers.new()
    for i,q in enumerate([(0,0),(1,0),(1,1),(0,1)]):uv.data[i].uv=q
    ma=bpy.data.materials.new(name)
    ma.use_nodes=True;nt=ma.node_tree
    tex=nt.nodes.new('ShaderNodeTexImage');tex.image=bpy.data.images[im]
    nt.links.new(tex.outputs[0],nt.nodes.get('Principled BSDF').inputs['Base Color'])
    m.materials[0]=ma
plane('Sky',[(-96,-30,-70),(96,-30,-70),(96,50,-70),(-96,50,-70)],'Dusk')
plane('Shade',[(-.5,0,.5),(.5,0,.5),(.5,0,-.5),(-.5,0,-.5)],'Soft')
print('Exporting',len(bpy.data.objects),flush=True)
bpy.ops.export_scene.gltf(filepath=os.path.join(root,'court.glb'),export_format='GLB',export_image_format='AUTO',export_yup=True,export_vertex_color='MATERIAL',export_attributes=True)
# Percussion samples and score chimes synthesised inside Blender
import wave
def sample(name,pitch,duration,kind):
    sr=24000
    t=np.arange(int(sr*duration))/sr
    rng=np.random.default_rng(7)
    w=rng.normal(0,.29,len(t))
    if kind=='hit':
        arr=(w+np.sin(t*6.28*pitch*(1-.62*t))*.54+np.sin(t*6.28*pitch*3.22)*.34)*np.exp(-t*37)
        arr+=w*np.exp(-t*9)*.41+np.sin(t*6.28*129)*np.exp(-t*27)*.42
    else:
        arr=np.zeros_like(t)
        for i,note in enumerate(pitch):
            d=np.maximum(0,t-.082*i)
            arr+=np.sin(d*note*6.28)*np.exp(-d*6)*np.minimum(1,d*200)
    with wave.open(os.path.join(root,name+'.wav'),'wb') as f:
        f.setparams((1,2,sr,0,'NONE',''))
        f.writeframes(np.int16(arr/max(abs(arr))*27000).tobytes())
sample('tap',537,.32,'hit')
sample('power',329,.38,'hit')
sample('point',[784,988,1175],.92,'chime')
sample('loss',[587,392],.66,'chime')
sample('win',[587,784,988,1175,1568],1.33,'chime')
# Menu glyphs drawn as Blender image data
y,x=np.mgrid[0:24:128j,0:24:128j]
def line(ax,ay,bx,by,w):
    t=np.clip(((x-ax)*(bx-ax)+(y-ay)*(by-ay))/((bx-ax)**2+(by-ay)**2),0,1)
    return np.hypot(x-ax-t*(bx-ax),y-ay-t*(by-ay))<w
def icon(name,mask):
    im=bpy.data.images.new(name,128,128,alpha=True)
    im.pixels.foreach_set(np.ascontiguousarray(np.dstack([np.ones((128,128,3)),mask]),dtype='f').ravel())
    im.filepath_raw=os.path.join(root,name+'.png');im.file_format='PNG';im.save();im.pack()
icon('Pause',line(8,5,8,19,1.85)|line(16,5,16,19,1.85))
speaker=(x>2)&(x<12)&(abs(y-12)<np.maximum(x-5,3))
mask=speaker.copy()
for rad in [7,11]:
    mask|=(abs(np.hypot(x-10,y-12)-rad)<.96)&(x-10>abs(y-12)*1.18)
icon('Sound',mask)
icon('Silent',speaker|line(16,9,22,15,1)|line(16,15,22,9,1))
# Stage the editable Blender file in the opening pose, leaving GLB joints in rest pose.
from mathutils import Matrix
def orient(ob,x=0,y=0,z=0):
    b=Matrix.Rotation(pi/2,3,'X')
    rot=b@(Matrix.Rotation(x,3,'X')@Matrix.Rotation(y,3,'Y')@Matrix.Rotation(z,3,'Z'))@b.inverted()
    ob.rotation_euler=rot.to_euler()
for tag,s in [('Kai',1),('Rin',-1)]:
    item=lambda k:bpy.data.objects[tag+k]
    item('').location=xyz((s*1.06,0,s*4.27))
    orient(item(''),0,(pi if s<0 else 0)+.055)
    item('Body').location=xyz((0,.792,0))
    orient(item('Body'),-.115,-.18)
    orient(item('Head'),.08,.138)
    for leg,m in [('L',-1),('R',1)]:
        orient(item(leg+'Hip'),.39+.1*m,.18,m*.3)
        orient(item(leg+'Knee'),-.51)
        orient(item(leg+'Foot'),.235-.1*m,0,-m*.28)
    orient(item('LArm'),1.29 if s==1 else .36,0,-.75 if s==1 else -.44)
    orient(item('LElbow'),.58 if s==1 else .97,0,.16 if s==1 else -.19)
    orient(item('RArm'),.36,0,.68)
    orient(item('RElbow'),1.11,0,.24)
    orient(item('Bat'),-1.43,.32,-1.36)
bpy.data.objects['Birdie'].location=xyz((.46,1.17,3.77))
orient(bpy.data.objects['Birdie'],.42,0,.28)
for n in ['Shade','Halo','Blossom','Spark']:
    bpy.data.objects[n].hide_set(True);bpy.data.objects[n].hide_render=True
sky=bpy.data.objects['Sky']
sky.visible_shadow=False
nt=sky.data.materials[0].node_tree
em=nt.nodes.new('ShaderNodeEmission')
nt.links.new(nt.nodes.get('Image Texture').outputs[0],em.inputs[0])
nt.links.new(em.outputs[0],nt.nodes.get('Material Output').inputs[0])
# Studio camera and lighting
bpy.ops.object.camera_add(location=xyz((0,3.82,11.1)))
cam=bpy.context.object
cam.rotation_euler=(V(xyz((0,1.62,0)))-cam.location).to_track_quat('-Z','Y').to_euler()
cam.data.lens=25.71
sc=bpy.context.scene
sc.camera=cam
bpy.ops.object.light_add(type='SUN',location=(4,7,8))
sun=bpy.context.object;sun.data.energy=3.2;sun.rotation_euler=(.8,.56,.13)
sc.world=bpy.data.worlds.new('Lavender');sc.world.color=(.53,.41,.49)
sc.render.resolution_x=1920;sc.render.resolution_y=1080
sc.view_settings.view_transform='Standard'
sc.render.engine='CYCLES'
sc.cycles.samples=12
sc.cycles.use_denoising=True
sc.render.resolution_percentage=100
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            sp=area.spaces.active
            sp.region_3d.view_perspective='CAMERA';sp.region_3d.view_camera_zoom=9
            sp.overlay.show_overlays=False
            sp.shading.color_type='VERTEX'
            sp.shading.light='STUDIO'
            sp.shading.show_cavity=True
for n in ['tap','power','point','loss','win']:
    snd=bpy.data.sounds.load(os.path.join(root,n+'.wav'));snd.pack();snd.use_fake_user=True
for im in bpy.data.images:im.use_fake_user=True
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(root,'SkyRally.blend'),compress=True)

