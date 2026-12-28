#include <libproc.h>
#include <stdio.h>
#include <stdlib.h>
#include <mach/mach_time.h>
int main(int c, char **v) {
  mach_timebase_info_data_t t; mach_timebase_info(&t);
  for (int i = 1; i < c; i++) { struct rusage_info_v4 r; if (proc_pid_rusage(atoi(v[i]), RUSAGE_INFO_V4, (rusage_info_t *)&r)) return 1;
  double k = (double)t.numer / t.denom / 1e6;
  printf("{\"cpuMs\":%.2f,\"minstr\":%.2f,\"wakeups\":%llu,\"idleWakeups\":%llu,\"footprintMB\":%.1f,\"peakMB\":%.1f,\"readMB\":%.2f,\"writeMB\":%.2f}\n", (r.ri_user_time + r.ri_system_time) * k, r.ri_instructions / 1e6, r.ri_interrupt_wkups, r.ri_pkg_idle_wkups, r.ri_phys_footprint / 1048576.0, r.ri_lifetime_max_phys_footprint / 1048576.0, r.ri_diskio_bytesread / 1048576.0, r.ri_diskio_byteswritten / 1048576.0); }
}
