import bpy,sys,numpy as np
bpy.ops.wm.open_mainfile(filepath=sys.argv[-1],use_scripts=False,load_ui=False)
m=bpy.data.objects['GEO-body_male_realistic'].data
a=np.empty(len(m.polygons),np.int32);m.attributes['.sculpt_face_set'].data.foreach_get('value',a);np.save('/home/user/work/fs.npy',a)
