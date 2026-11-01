/* Test-only macOS process snapshot. Uses SDK definitions; emits only selected PIDs. */
#include <sys/types.h>
#include <sys/sysctl.h>
#include <sys/proc.h>
#include <libproc.h>
#include <errno.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

int main(int argc,char **argv){
  if(argc<2||argc>8192){fprintf(stderr,"invalid arguments\n");return 2;}
  pid_t *wanted=calloc((size_t)argc,sizeof(*wanted));if(!wanted)return 3;
  for(int i=1;i<argc;i++){char *end;long n=strtol(argv[i],&end,10);if(*end||n<1||n>INT_MAX){fprintf(stderr,"invalid pid\n");return 2;}wanted[i-1]=(pid_t)n;}
  int mib[4]={CTL_KERN,KERN_PROC,KERN_PROC_ALL,0};struct kinfo_proc *items=NULL;size_t len=0;int ok=0;
  for(int attempt=0;attempt<3;attempt++){
    if(sysctl(mib,4,NULL,&len,NULL,0)<0||len==0||len>64*1024*1024){perror("census size");return 4;}
    size_t cap=len+sizeof(struct kinfo_proc)*128;void *p=realloc(items,cap);if(!p){free(items);return 3;}items=p;len=cap;
    if(sysctl(mib,4,items,&len,NULL,0)==0){ok=1;break;}if(errno!=ENOMEM){perror("census");free(items);return 4;}
  }
  if(!ok||len%sizeof(struct kinfo_proc)){fprintf(stderr,"incomplete census\n");free(items);return 4;}
  size_t count=len/sizeof(struct kinfo_proc);unsigned char *selected=calloc(count,1);if(!selected){free(items);return 3;}
  for(size_t i=0;i<count;i++)for(int j=1;j<argc;j++)if(items[i].kp_proc.p_pid==wanted[j-1])selected[i]=1;
  for(int changed=1;changed;){changed=0;for(size_t i=0;i<count;i++)if(!selected[i])for(size_t j=0;j<count;j++)if(selected[j]&&items[i].kp_eproc.e_ppid==items[j].kp_proc.p_pid&&items[i].kp_proc.p_pid>0){selected[i]=1;changed=1;break;}}
  printf("{\"schema\":1,\"recordSize\":%zu,\"records\":[",sizeof(struct kinfo_proc));int comma=0;
  for(size_t i=0;i<count;i++)if(selected[i]){
    struct kinfo_proc *k=&items[i];pid_t p=k->kp_proc.p_pid;int state=k->kp_proc.p_stat;
    if(p<=0||state<SIDL||state>SZOMB||k->kp_proc.p_starttime.tv_usec<0||k->kp_proc.p_starttime.tv_usec>=1000000){fprintf(stderr,"invalid selected record pid=%d ppid=%d status=%d startSec=%lld startUsec=%d\n",p,k->kp_eproc.e_ppid,state,(long long)k->kp_proc.p_starttime.tv_sec,k->kp_proc.p_starttime.tv_usec);free(items);free(selected);return 5;}
    const char *role="unknown";char path[PROC_PIDPATHINFO_MAXSIZE];if(state!=SZOMB){int n=proc_pidpath(p,path,sizeof(path));if(n>0){const char *base=strrchr(path,'/');base=base?base+1:path;role=strstr(base,"GoogleUpdater")?"updater":"other";}}
    printf("%s{\"pid\":%d,\"ppid\":%d,\"uid\":%u,\"status\":%d,\"startSec\":%lld,\"startUsec\":%d,\"role\":\"%s\"}",comma?",":"",p,k->kp_eproc.e_ppid,k->kp_eproc.e_ucred.cr_uid,state,(long long)k->kp_proc.p_starttime.tv_sec,k->kp_proc.p_starttime.tv_usec,role);comma=1;
  }
  printf("]}\n");free(items);free(selected);free(wanted);return 0;
}
