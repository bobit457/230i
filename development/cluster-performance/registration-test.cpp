// Host-only test against upstream renderer settings API. No vehicle connection.
#include <unistd.h>
#include <iostream>
#include <vector>
#include <string>
#include "settings.h"
int main(int argc,char**argv) {
    if(argc!=3)return 2;
    cld::Config c;crs::define_keys(&c);std::string err;
    if(!c.load(argv[1],&err)){std::cerr<<err;return 1;}
    if(!c.set_pair(std::string("drop_ins = ")+argv[2]+"/*.conf",&err)){std::cerr<<err;return 1;}
    std::vector<std::string> report;crs::load_drop_ins(&c,getuid(),&report);
    size_t loaded=0;for(auto& s:report){std::cout<<s<<"\n";if(s.find("loaded ")==0)++loaded;}
    std::vector<crs::TargetSpec> targets;
    if(loaded!=2||!crs::load_targets(c,8,&targets,&err)){std::cerr<<err;return 1;}
    if(c.str("id8_m230iperf_content")!="43204979"||c.str("id8_m230iphoto_content")!="43204978"||
       c.str("id8_m230iperf_focus")!="0"||c.str("id8_m230iphoto_focus")!="0")return 1;
    std::cout<<"PASS both independent ID8 registrations, no content/scene collision, focus disabled\n";
}
