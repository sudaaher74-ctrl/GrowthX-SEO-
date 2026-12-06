# Retired after inspecting the live VHD parent chain on 6 December 2026.
# Reigel-Recovered on C: is a differencing disk whose parent is this D: VHD.
# A stopped Ubuntu registration does not mean its VHD is unused.
$ErrorActionPreference = 'Stop'
throw 'Compaction refused: D:\Reigel\Ubuntu\ext4.vhdx is the parent of the live Reigel-Recovered production disk. Preserve both disks and use a separately reviewed maintenance or standalone-migration plan.'
