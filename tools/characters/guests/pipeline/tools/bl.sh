#!/bin/bash
# usage: bl.sh script.py [args...]   (runs Blender 4.2 headless with the MPFB user dir)
# SHADOW_SCRATCH = the relocated scratch root (default: the retired session scratchpad); BLENDER = a Blender >= 4.2 binary
S=${SHADOW_SCRATCH:-<claude-tmp>
export SHADOW_SCRATCH=$S
export BLENDER_USER_RESOURCES=$S/realism/characters/bl_user
BL=${BLENDER:-$S/realism/characters/blender-4.2.9-linux-x64/blender}
script=$1; shift
exec timeout ${BL_TIMEOUT:-900} $BL -b --python-exit-code 1 -P "$script" -- "$@"
