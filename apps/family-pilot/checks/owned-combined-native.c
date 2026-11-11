/* Private prototype. Single invocation; observations are sequential, not atomic. */
#define main memory_original_main
#include "owned-process-memory.c"
#undef main
#include <sys/proc.h>
struct entry {struct kinfo_proc k; const char *role;};
struct census {struct entry *v; size_t n;};
static int cmpentry(const void *a,const void *b){pid_t x=((const struct entry*)a)->k.kp_proc.p_pid,y=((const struct entry*)b)->k.kp_proc.p_pid;return (x>y)-(x<y);}
static int fail(const char *phase,pid_t p,int error){fprintf(stderr,"combined-sample phase=%s pid=%d errno=%d\n",phase,(int)p,error);return 0;}
static int fail_measure(const char *phase,pid_t p,const char *detail,const struct entry *entry){
 int id=!strcmp(detail,"identity-before")||!strcmp(detail,"identity-after");
 int error=id?diag_errno:(!strcmp(detail,"usage")?errno:0);
 const struct kinfo_proc *k=&entry->k;
 fprintf(stderr,"combined-sample phase=%s pid=%d errno=%d detail=%s return=%d fault=%s uid=%u startSec=%lld startUsec=%d ppid=%d\n",phase,(int)p,error,detail,id?diag_return:0,id?diag_fault:"none",k->kp_eproc.e_ucred.cr_uid,(long long)k->kp_proc.p_starttime.tv_sec,k->kp_proc.p_starttime.tv_usec,k->kp_eproc.e_ppid);return 0;
}
static int take_census(const pid_t *seeds,int n,struct census *out){
 int mib[4]={CTL_KERN,KERN_PROC,KERN_PROC_ALL,0},ok=0;struct kinfo_proc *items=NULL;size_t len=0;
 for(int attempt=0;attempt<3;attempt++){
  if(sysctl(mib,4,NULL,&len,NULL,0)<0||len==0||len>64*1024*1024){free(items);return fail("census-size",0,errno);}
  size_t cap=len+sizeof(struct kinfo_proc)*128;void *p=realloc(items,cap);if(!p){free(items);return fail("allocation",0,errno);}items=p;len=cap;
  if(sysctl(mib,4,items,&len,NULL,0)==0){ok=1;break;}if(errno!=ENOMEM){int e=errno;free(items);return fail("census",0,e);}
 }
 if(!ok||len%sizeof(*items)){free(items);return fail("census-incomplete",0,0);}
 size_t count=len/sizeof(*items);unsigned char *selected=calloc(count,1);if(!selected){free(items);return fail("allocation",0,errno);}
 for(size_t i=0;i<count;i++)for(int j=0;j<n;j++)if(items[i].kp_proc.p_pid==seeds[j])selected[i]=1;
 for(int changed=1;changed;){changed=0;for(size_t i=0;i<count;i++)if(!selected[i])for(size_t j=0;j<count;j++)if(selected[j]&&items[i].kp_eproc.e_ppid==items[j].kp_proc.p_pid&&items[i].kp_proc.p_pid>0){selected[i]=1;changed=1;break;}}
 size_t size=0;for(size_t i=0;i<count;i++)if(selected[i])size++;
 if(!size||size>4096){free(items);free(selected);return fail("census-count",0,0);}
 out->v=calloc(size,sizeof(*out->v));if(!out->v){free(items);free(selected);return fail("allocation",0,errno);}out->n=size;size_t at=0;
 for(size_t i=0;i<count;i++)if(selected[i]){
  struct kinfo_proc *k=&items[i];pid_t p=k->kp_proc.p_pid;int status=k->kp_proc.p_stat;
  if(p<=0||status<SIDL||status>SZOMB||status==SZOMB||k->kp_eproc.e_ucred.cr_uid!=getuid()||k->kp_proc.p_starttime.tv_sec<=0||(uint64_t)k->kp_proc.p_starttime.tv_sec>MAX_SAFE||k->kp_proc.p_starttime.tv_usec<0||k->kp_proc.p_starttime.tv_usec>=1000000){free(items);free(selected);return fail("census-identity",p,0);}
  const char *role="unknown";char path[PROC_PIDPATHINFO_MAXSIZE];int r=proc_pidpath(p,path,sizeof(path));if(r>0){const char *base=strrchr(path,'/');base=base?base+1:path;role=strstr(base,"GoogleUpdater")?"updater":"other";}
  out->v[at].k=*k;out->v[at++].role=role;
 }
 free(items);free(selected);qsort(out->v,out->n,sizeof(*out->v),cmpentry);
 for(size_t i=1;i<out->n;i++)if(out->v[i-1].k.kp_proc.p_pid==out->v[i].k.kp_proc.p_pid)return fail("census-duplicate",out->v[i].k.kp_proc.p_pid,0);
 return 1;
}
static int census_equal(const struct census *a,const struct census *b){if(a->n!=b->n)return 0;for(size_t i=0;i<a->n;i++){const struct kinfo_proc *x=&a->v[i].k,*y=&b->v[i].k;if(x->kp_proc.p_pid!=y->kp_proc.p_pid||x->kp_eproc.e_ucred.cr_uid!=y->kp_eproc.e_ucred.cr_uid||x->kp_proc.p_starttime.tv_sec!=y->kp_proc.p_starttime.tv_sec||x->kp_proc.p_starttime.tv_usec!=y->kp_proc.p_starttime.tv_usec)return 0;}return 1;}
static int match_row(const struct entry *e,const struct row *r){return (uint32_t)e->k.kp_proc.p_pid==r->id.pbi_pid&&e->k.kp_eproc.e_ucred.cr_uid==r->id.pbi_uid&&(uint64_t)e->k.kp_proc.p_starttime.tv_sec==r->id.pbi_start_tvsec&&(uint64_t)e->k.kp_proc.p_starttime.tv_usec==r->id.pbi_start_tvusec;}
static void print_census(const struct census *c){printf("{\"schema\":1,\"recordSize\":%zu,\"records\":[",sizeof(struct kinfo_proc));for(size_t i=0;i<c->n;i++){const struct kinfo_proc *k=&c->v[i].k;printf("%s{\"pid\":%d,\"ppid\":%d,\"uid\":%u,\"status\":%d,\"startSec\":%lld,\"startUsec\":%d,\"role\":\"%s\"}",i?",":"",k->kp_proc.p_pid,k->kp_eproc.e_ppid,k->kp_eproc.e_ucred.cr_uid,k->kp_proc.p_stat,(long long)k->kp_proc.p_starttime.tv_sec,k->kp_proc.p_starttime.tv_usec,c->v[i].role);}printf("]}");}
int main(int argc,char **argv){
 if(argc<2||argc>4097){fail("arguments",0,0);return 2;}int n=argc-1;pid_t *ids=calloc((size_t)n,sizeof(*ids));struct census before={0},after={0};struct row *a=NULL,*b=NULL;int rc=3;
 if(!ids){fail("allocation",0,errno);return 3;}
 for(int i=0;i<n;i++){const char *s=argv[i+1];if(!*s){fail("arguments",0,0);goto done;}for(const unsigned char *p=(const unsigned char*)s;*p;p++)if(!isdigit(*p)){fail("arguments",0,0);goto done;}char *end=NULL;errno=0;long v=strtol(s,&end,10);if(errno||*end||v<1||v>INT_MAX){fail("arguments",0,0);goto done;}for(int j=0;j<i;j++)if(ids[j]==v){fail("arguments",0,0);goto done;}ids[i]=(pid_t)v;}
 double cs=monotonic_ms();if(cs<0||!take_census(ids,n,&before))goto done;double ce=monotonic_ms();if(ce<cs)goto clockfail;
 int rootFound=0;for(size_t i=0;i<before.n;i++)if(before.v[i].k.kp_proc.p_pid==ids[0])rootFound=1;if(!rootFound){fail("root-missing",ids[0],0);goto done;}
 a=calloc(before.n,sizeof(*a));b=calloc(before.n,sizeof(*b));if(!a||!b){fail("allocation",0,errno);goto done;}
 double as=monotonic_ms();if(as<ce)goto clockfail;
 for(size_t i=0;i<before.n;i++){pid_t p=before.v[i].k.kp_proc.p_pid;const char *err=measure(p,&a[i]);if(err||!match_row(&before.v[i],&a[i])){if(err)fail_measure("measure-a",p,err,&before.v[i]);else fail("census-row-a",p,0);goto done;}}
 struct system_read sa=system_sample();double ae=monotonic_ms(),bs=monotonic_ms();if(ae<as||bs<ae)goto clockfail;
 for(size_t i=0;i<before.n;i++){pid_t p=before.v[i].k.kp_proc.p_pid;const char *err=measure(p,&b[i]);if(err||!match_row(&before.v[i],&b[i])||!same(&a[i].id,&b[i].id)){if(err)fail_measure("measure-b",p,err,&before.v[i]);else fail("census-row-b",p,0);goto done;}}
 struct system_read sb=system_sample();double be=monotonic_ms(),ds=monotonic_ms();if(be<bs||ds<be)goto clockfail;
 if(!sa.pressureValid||!sa.swapValid||!sb.pressureValid||!sb.swapValid){fail("system-memory",0,0);goto done;}
 if(!take_census(ids,n,&after))goto done;double de=monotonic_ms();if(de<ds)goto clockfail;if(!census_equal(&before,&after)){fail("census-changed",0,0);goto done;}
 printf("{\"schema\":1,\"before\":");print_census(&before);printf(",\"after\":");print_census(&after);printf(",\"memory\":{\"schema\":2,\"setA\":{\"startMonotonicMs\":%.6f,\"endMonotonicMs\":%.6f,\"processes\":",as,ae);print_rows(a,(int)before.n);printf(",\"systemMemory\":");print_system(&sa);printf("},\"setB\":{\"startMonotonicMs\":%.6f,\"endMonotonicMs\":%.6f,\"processes\":",bs,be);print_rows(b,(int)before.n);printf(",\"systemMemory\":");print_system(&sb);printf("}},\"window\":{\"beforeStart\":%.6f,\"beforeEnd\":%.6f,\"afterStart\":%.6f,\"afterEnd\":%.6f,\"clock\":\"CLOCK_MONOTONIC milliseconds\"}}\n",cs,ce,ds,de);rc=0;goto done;
clockfail:fail("clock",0,errno);
done:free(ids);free(a);free(b);free(before.v);free(after.v);return rc;
}
