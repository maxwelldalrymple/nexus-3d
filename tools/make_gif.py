"""Build docs/demo.gif (the README preview) from docs/demo.mp4: a highlight of each feature.

    cd docs && python ../tools/make_gif.py    # reads demo1080.mp4 -> writes demo.gif; edit the clip list (start, seconds)
"""
import subprocess
clips=[(13.5,4.5),(24.5,5),(49.5,3),(58,5.5),(69.5,3),(74,4.5),(88,3.5),(102,4),(117,3),(128,4.5),(146,4),(158,4),(166,4),(177,3.5),(184,4.5)]
f="".join(f"[0:v]trim=start={s}:duration={d},setpts=PTS-STARTPTS[v{i}];" for i,(s,d) in enumerate(clips))
f+="".join(f"[v{i}]" for i in range(len(clips)))+f"concat=n={len(clips)}:v=1:a=0[c];"
f+="[c]fps=8,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle[g]"
subprocess.run(["ffmpeg","-loglevel","error","-y","-i","demo.mp4","-filter_complex",f,"-map","[g]","demo.gif"],check=True)
print(sum(d for _,d in clips))
