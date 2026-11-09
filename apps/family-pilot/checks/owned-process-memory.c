/* Explicit same-user PIDs only; two sequential complete census sets, no mutation. */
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
#include <time.h>
#include <unistd.h>
#define MAX_SAFE UINT64_C(9007199254740991)
struct row {struct proc_bsdinfo id;struct rusage_info_v4 usage;};
struct system_read {int pressureValid,swapValid;uint32_t pressure;uint64_t swap;};
static int diag_return=0,diag_errno=0;static const char *diag_fault="none";
static int identity(pid_t p,struct proc_bsdinfo *b){
 memset(b,0,sizeof(*b));errno=0;diag_return=proc_pidinfo(p,PROC_PIDTBSDINFO,0,b,sizeof(*b));diag_errno=errno;diag_fault="none";
 if(diag_return!=(int)sizeof(*b)){diag_fault="proc-pidinfo";return 0;}
 if(b->pbi_pid!=(uint32_t)p){diag_fault="pid";return 0;}
 if(b->pbi_uid!=getuid()){diag_fault="uid";return 0;}
 if(b->pbi_status==0){diag_fault="status";return 0;}
 if(b->pbi_status==SZOMB){diag_fault="zombie";return 0;}
 if(b->pbi_start_tvsec==0||b->pbi_start_tvsec>MAX_SAFE||b->pbi_start_tvusec>=1000000){diag_fault="start";return 0;}
 return 1;
}
static int same(const struct proc_bsdinfo *a,const struct proc_bsdinfo *b){return a->pbi_pid==b->pbi_pid&&a->pbi_uid==b->pbi_uid&&a->pbi_start_tvsec==b->pbi_start_tvsec&&a->pbi_start_tvusec==b->pbi_start_tvusec;}
static const char *measure(pid_t p,struct row *row){struct proc_bsdinfo after;memset(row,0,sizeof(*row));if(!identity(p,&row->id))return "identity-before";if(proc_pid_rusage(p,RUSAGE_INFO_V4,(rusage_info_t *)&row->usage)!=0)return "usage";if(!identity(p,&after))return "identity-after";if(!same(&row->id,&after))return "identity-changed";struct rusage_info_v4 *u=&row->usage;if(u->ri_phys_footprint>MAX_SAFE||u->ri_resident_size>MAX_SAFE||u->ri_user_time>MAX_SAFE||u->ri_system_time>MAX_SAFE||u->ri_lifetime_max_phys_footprint>MAX_SAFE)return "counter-range";return NULL;}
static double monotonic_ms(void){struct timespec t;if(clock_gettime(CLOCK_MONOTONIC,&t))return -1;return (double)t.tv_sec*1000.0+(double)t.tv_nsec/1000000.0;}
static struct system_read system_sample(void){struct system_read out={0};size_t n=sizeof(out.pressure);out.pressureValid=sysctlbyname("kern.memorystatus_vm_pressure_level",&out.pressure,&n,NULL,0)==0&&n==sizeof(out.pressure);struct xsw_usage swap;memset(&swap,0,sizeof(swap));n=sizeof(swap);out.swapValid=sysctlbyname("vm.swapusage",&swap,&n,NULL,0)==0&&n==sizeof(swap)&&swap.xsu_used<=MAX_SAFE;if(out.swapValid)out.swap=swap.xsu_used;return out;}
static void print_system(const struct system_read *s){printf("{\"pressureValid\":%s,\"swapValid\":%s,\"pressureLevel\":",s->pressureValid?"true":"false",s->swapValid?"true":"false");if(s->pressureValid)printf("%" PRIu32,s->pressure);else printf("null");printf(",\"normalLevel\":%u,\"warningLevel\":%u,\"criticalLevel\":%u,\"swapUsedBytes\":",(unsigned)DISPATCH_MEMORYPRESSURE_NORMAL,(unsigned)DISPATCH_MEMORYPRESSURE_WARN,(unsigned)DISPATCH_MEMORYPRESSURE_CRITICAL);if(s->swapValid)printf("%" PRIu64,s->swap);else printf("null");printf("}");}
static void print_rows(const struct row *rows,int count){printf("[");for(int i=0;i<count;i++){const struct proc_bsdinfo *b=&rows[i].id;const struct rusage_info_v4 *u=&rows[i].usage;printf("%s{\"pid\":%u,\"uid\":%u,\"startSec\":%" PRIu64 ",\"startUsec\":%" PRIu64 ",\"ledgerChargeBytes\":%" PRIu64 ",\"rssBytes\":%" PRIu64 ",\"userCpuMachTicks\":%" PRIu64 ",\"systemCpuMachTicks\":%" PRIu64 ",\"lifetimePeakLedgerBytes\":%" PRIu64 "}",i?",":"",b->pbi_pid,b->pbi_uid,b->pbi_start_tvsec,b->pbi_start_tvusec,u->ri_phys_footprint,u->ri_resident_size,u->ri_user_time,u->ri_system_time,u->ri_lifetime_max_phys_footprint);}printf("]");}
int main(int argc,char **argv){if(argc<2||argc>4097){fprintf(stderr,"invalid PID count\n");return 2;}int count=argc-1;pid_t *ids=calloc((size_t)count,sizeof(*ids));struct row *a=calloc((size_t)count,sizeof(*a)),*b=calloc((size_t)count,sizeof(*b));if(!ids||!a||!b){free(ids);free(a);free(b);return 2;}
 for(int i=0;i<count;i++){char *s=argv[i+1];for(const unsigned char *c=(const unsigned char*)s;*c;c++)if(!isdigit(*c)){fprintf(stderr,"invalid PID\n");goto fail;}char *end=NULL;errno=0;long n=strtol(s,&end,10);if(errno||!*s||*end||n<1||n>INT_MAX){fprintf(stderr,"invalid PID\n");goto fail;}for(int j=0;j<i;j++)if(ids[j]==n){fprintf(stderr,"duplicate PID\n");goto fail;}ids[i]=(pid_t)n;}
 double aStart=monotonic_ms();if(aStart<0)goto fail;for(int i=0;i<count;i++){const char *error=measure(ids[i],&a[i]);if(error){fprintf(stderr,"memory-sample set=A pid=%d phase=%s return=%d errno=%d fault=%s\n",ids[i],error,(!strcmp(error,"identity-before")||!strcmp(error,"identity-after"))?diag_return:0,(!strcmp(error,"identity-before")||!strcmp(error,"identity-after"))?diag_errno:0,(!strcmp(error,"identity-before")||!strcmp(error,"identity-after"))?diag_fault:"none");goto fail;}}struct system_read sysA=system_sample();double aEnd=monotonic_ms(),bStart=monotonic_ms();if(aEnd<aStart||bStart<aEnd)goto fail;for(int i=0;i<count;i++){const char *error=measure(ids[i],&b[i]);if(!error&&!same(&a[i].id,&b[i].id))error="set-identity-changed";if(error){fprintf(stderr,"memory-sample set=B pid=%d phase=%s return=%d errno=%d fault=%s\n",ids[i],error,(!strcmp(error,"identity-before")||!strcmp(error,"identity-after"))?diag_return:0,(!strcmp(error,"identity-before")||!strcmp(error,"identity-after"))?diag_errno:0,(!strcmp(error,"identity-before")||!strcmp(error,"identity-after"))?diag_fault:"none");goto fail;}}struct system_read sysB=system_sample();double bEnd=monotonic_ms();if(bEnd<bStart)goto fail;
 printf("{\"schema\":2,\"setA\":{\"startMonotonicMs\":%.6f,\"endMonotonicMs\":%.6f,\"processes\":",aStart,aEnd);print_rows(a,count);printf(",\"systemMemory\":");print_system(&sysA);printf("},\"setB\":{\"startMonotonicMs\":%.6f,\"endMonotonicMs\":%.6f,\"processes\":",bStart,bEnd);print_rows(b,count);printf(",\"systemMemory\":");print_system(&sysB);puts("}}");free(ids);free(a);free(b);return 0;
fail:free(ids);free(a);free(b);return 3;}
