import json,sys
def P(id,item,room,x,z,rot,focal=False):
    d={"id":id,"item":item,"room":room,"position":[x,z],"rotation":rot}
    if focal: d["focal"]=True
    return d
def moods(r,w,e,m): return {"reading":{"palette":{"sky":r[0],"fill":r[1]},"ambient":r[2]},"work":{"palette":{"sky":w[0],"fill":w[1]},"ambient":w[2]},
  "evening":{"palette":{"sky":e[0],"fill":e[1]},"ambient":e[2]},"movie":{"palette":{"sky":m[0],"fill":m[1]},"ambient":m[2]}}
EXTRAS=[P("mirror","mirror-cabinet","bathroom",5.12,4.2,90),P("kitchen-rail","kitchen-wall-rail","kitchen",5.38,3.5,270)]
D={}
D['round2-split-rooms']=dict(name="Split rooms: one desk per room",style="warm minimal",
  palette={"dominant":"#efe9df","secondary":"#a98b6d","accent":"#3d5a4c","floor":"#c4a682","walls":"#efe9df"},
  moods=moods(("#2a2019","#ffc98f",.35),("#e8e4dc","#f8f4ec",1),("#2c2420","#ffbe82",.45),("#121212","#6f7f99",.12)),
  placements=[P("desk-living","desk-100","living",2.56,.33,0),P("chair-living","desk-chair","living",2.56,.9,180),
    P("sofa","sofa-2","living",4.4,1.6,180,True),
    P("dining","table-drop-leaf","living",6.74,1.2,90),P("dining-chair-1","folding-chair","living",6.3,.95,270),P("dining-chair-2","folding-chair","living",6.3,1.45,270),
    P("bed","bed-double-140","bedroom",2.1,4.79,180,True),P("desk-bedroom","desk-100","bedroom",.36,3.6,270),P("chair-bedroom","desk-chair","bedroom",.92,3.6,90),
    P("wardrobe","wardrobe-120","bedroom",.41,5.16,270)]+EXTRAS)
for k,v in D.items():
    d={"id":k,"status":"proposed","notes":"",**v}
    json.dump(d,open(f"data/designs/{k}.json","w",encoding="utf8"),indent=2); open(f"data/designs/{k}.json","a").write("\n")
