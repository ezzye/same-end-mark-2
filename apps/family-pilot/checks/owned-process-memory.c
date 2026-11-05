/* Explicit same-user PIDs only; no enumeration, signals, or process mutation. */
#include <sys/types.h>
#include <sys/proc.h>
#include <sys/proc_info.h>
#include <sys/resource.h>
#include <sys/sysctl.h>
#include <dispatch/dispatch.h>
#include <libproc.h>
#include <errno.h>
#include <ctype.h>
#include <inttypes.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#define MAX_SAFE UINT64_C(9007199254740991)
static int identity(pid_t p, struct proc_bsdinfo *b) {
  memset(b,0,sizeof(*b));
  if(proc_pidinfo(p,PROC_PIDTBSDINFO,0,b,sizeof(*b)) != sizeof(*b)) return 0;
  return b->pbi_pid==(uint32_t)p && b->pbi_uid==getuid() && b->pbi_status>0 && b->pbi_status!=SZOMB && b->pbi_start_tvsec>0 && b->pbi_start_tvsec<=MAX_SAFE && b->pbi_start_tvusec<1000000;
}
static int same(const struct proc_bsdinfo *a,const struct proc_bsdinfo *b) {
 return a->pbi_pid==b->pbi_pid && a->pbi_uid==b->pbi_uid && a->pbi_start_tvsec==b->pbi_start_tvsec && a->pbi_start_tvusec==b->pbi_start_tvusec;
}
int main(int argc,char **argv) {
 if(argc<2||argc>4097) { fprintf(stderr,"invalid PID count\n"); return 2; }
 pid_t *ids=calloc((size_t)argc-1,sizeof(*ids)); if(!ids)return 2;
 for(int i=1;i<argc;i++) {
   for(const unsigned char *c=(const unsigned char *)argv[i];*c;c++) if(!isdigit(*c)) {fprintf(stderr,"invalid PID\n");free(ids);return 2;}
   char *end=NULL; errno=0; long n=strtol(argv[i],&end,10);
   if(errno||!argv[i][0]||*end||n<1||n>INT_MAX) {fprintf(stderr,"invalid PID\n"); free(ids); return 2;}
   for(int j=1;j<i;j++) if(ids[j-1]==n) {fprintf(stderr,"duplicate PID\n");free(ids);return 2;}
   ids[i-1]=(pid_t)n;
 }
 printf("{\"schema\":1,\"processes\":[");
 for(int i=1;i<argc;i++) {
   struct proc_bsdinfo before,after; struct rusage_info_v4 usage; memset(&usage,0,sizeof(usage));
   if(!identity(ids[i-1],&before) || proc_pid_rusage(ids[i-1],RUSAGE_INFO_V4,(rusage_info_t *)&usage)!=0 || !identity(ids[i-1],&after) || !same(&before,&after)) {fprintf(stderr,"process identity or usage unavailable\n");free(ids);return 3;}
   if(usage.ri_phys_footprint>MAX_SAFE||usage.ri_resident_size>MAX_SAFE||usage.ri_user_time>MAX_SAFE||usage.ri_system_time>MAX_SAFE||usage.ri_lifetime_max_phys_footprint>MAX_SAFE) {fprintf(stderr,"counter exceeds JSON safe integer\n");free(ids);return 3;}
   printf("%s{\"pid\":%d,\"uid\":%u,\"startSec\":%" PRIu64 ",\"startUsec\":%" PRIu64 ",\"ledgerChargeBytes\":%" PRIu64 ",\"rssBytes\":%" PRIu64 ",\"userCpuMachTicks\":%" PRIu64 ",\"systemCpuMachTicks\":%" PRIu64 ",\"lifetimePeakLedgerBytes\":%" PRIu64 "}",i==1?"":",",ids[i-1],before.pbi_uid,before.pbi_start_tvsec,before.pbi_start_tvusec,usage.ri_phys_footprint,usage.ri_resident_size,usage.ri_user_time,usage.ri_system_time,usage.ri_lifetime_max_phys_footprint);
 }
 uint32_t pressure=0;size_t pressureSize=sizeof(pressure);
 int pressureValid=sysctlbyname("kern.memorystatus_vm_pressure_level",&pressure,&pressureSize,NULL,0)==0 && pressureSize==sizeof(pressure);
 struct xsw_usage swap;memset(&swap,0,sizeof(swap));size_t swapSize=sizeof(swap);
 int swapValid=sysctlbyname("vm.swapusage",&swap,&swapSize,NULL,0)==0 && swapSize==sizeof(swap) && swap.xsu_used<=MAX_SAFE;
 printf("],\"systemMemory\":{\"pressureValid\":%s,\"swapValid\":%s,\"pressureLevel\":",pressureValid?"true":"false",swapValid?"true":"false");
 if(pressureValid)printf("%" PRIu32,pressure);else printf("null");
 printf(",\"normalLevel\":%u,\"warningLevel\":%u,\"criticalLevel\":%u,\"swapUsedBytes\":",(unsigned)DISPATCH_MEMORYPRESSURE_NORMAL,(unsigned)DISPATCH_MEMORYPRESSURE_WARN,(unsigned)DISPATCH_MEMORYPRESSURE_CRITICAL);
 if(swapValid)printf("%" PRIu64,(uint64_t)swap.xsu_used);else printf("null");
 puts("}}");free(ids);return 0;
}
