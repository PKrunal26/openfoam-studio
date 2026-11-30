import bpy, numpy as np, os
D=os.path.dirname(os.path.abspath(__file__))
for az in ('208','243'):
    f=os.path.join(D,'out','diag_cp_%s.png'%az)
    if not os.path.exists(f): print('MISSING',f); continue
    im=bpy.data.images.load(f); im.colorspace_settings.name='sRGB'
    w,h=im.size; px=np.array(im.pixels[:],dtype=np.float32).reshape(h,w,4)
    mask=(px[...,0]+px[...,1]+px[...,2])>1e-5; cp=px[...,0][mask]*2-1
    print(f'CAM azim={az} pixels={int(mask.sum())} medianCp={np.median(cp):+.3f}')
    print(f'   Cp>+0.5 {100*(cp>0.5).mean():5.1f}%   Cp<-0.5 {100*(cp<-0.5).mean():5.1f}%   |Cp|<0.25 {100*(np.abs(cp)<0.25).mean():5.1f}%   clipped>=0.98 {100*(cp>=0.98).mean():5.1f}%')
