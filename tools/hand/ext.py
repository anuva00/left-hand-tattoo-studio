import bpy,sys,numpy as np
bpy.ops.wm.open_mainfile(filepath=sys.argv[-1],use_scripts=False,load_ui=False)
b=bpy.data.objects['GEO-body_male_realistic']; me=b.data
s0=bpy.context.scene
c=bpy.data.collections.new('q'); s0.collection.children.link(c); c.objects.link(b); b.hide_viewport=False
m=[x for x in b.modifiers if x.type=='MULTIRES'][0]; m.levels=3
bpy.context.view_layer.update(); dg=bpy.context.evaluated_depsgraph_get(); e=b.evaluated_get(dg).to_mesh()
V=np.empty(len(e.vertices)*3,np.float32); e.vertices.foreach_get('co',V); V=V.reshape(-1,3)
nl=np.array([len(p.vertices) for p in me.polygons]); print('base ngon',np.bincount(nl),len(e.vertices),len(e.polygons))
F=np.empty(len(e.loops),np.int32); e.loops.foreach_get('vertex_index',F); F=F.reshape(-1,4)
UV=np.empty(len(e.loops)*2,np.float32); e.uv_layers[0].data.foreach_get('uv',UV); UV=UV.reshape(-1,4,2)
own=np.repeat(np.arange(len(nl)),nl*16)
bv=np.array([v.co for v in me.vertices]); bf=[list(p.vertices) for p in me.polygons]
np.savez('body.npz',V=V,F=F,UV=UV,own=own,bv=bv,bf=np.array([f if len(f)==4 else f+[f[-1]]*(4-len(f)) for f in bf]))
