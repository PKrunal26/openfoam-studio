import os,sys,math
import numpy as np, bpy, mathutils as mu
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import blib, vtkio
blib.clear_scene()
blib.setup_cycles(samples=8, res=(960,540), view_transform="Standard", max_bounces=1)
blib.world_flat((0,0,0), 0.0)
d=vtkio.read('cases/wab/VTK/buildings/buildings_400.vtk')
v=np.asarray(d['point_data']['p'],float)/50.0
ob=blib.mesh_from_polys('B', d['points'], d['polys'], {'s':('POINT', v)})
m=bpy.data.materials.new('D'); m.use_nodes=True; nt=m.node_tree; nt.nodes.clear()
out=nt.nodes.new('ShaderNodeOutputMaterial'); em=nt.nodes.new('ShaderNodeEmission')
at=nt.nodes.new('ShaderNodeAttribute'); at.attribute_name='s'
mr=nt.nodes.new('ShaderNodeMapRange')
mr.inputs['From Min'].default_value=-1.0; mr.inputs['From Max'].default_value=1.0
nt.links.new(at.outputs['Fac'], mr.inputs['Value'])
nt.links.new(mr.outputs['Result'], em.inputs['Color'])
em.inputs['Strength'].default_value=1.0
nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
ob.data.materials.append(m)
P=d['points']; lo,hi=P.min(0),P.max(0); ext=float(np.max(hi-lo))
look=mu.Vector(((lo+hi)/2).tolist()); look.z=float(lo[2]+0.45*(hi[2]-lo[2]))
blib.add_camera(look, dist=float(sys.argv[-1])*ext, azim=float(sys.argv[-3]), elev=float(sys.argv[-2]), focal=55)
blib.render(os.path.join(os.path.dirname(os.path.abspath(__file__)),'out/diag_cp_%s.png'%sys.argv[-3]))
