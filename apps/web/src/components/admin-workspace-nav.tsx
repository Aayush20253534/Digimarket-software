"use client";
import Link from "next/link";
import {usePathname} from "next/navigation";
import {useAuth} from "@/components/auth-provider";

/** Shared administration tabs; links never change the route's authorization. */
export function AdminWorkspaceNav(){
 const {session}=useAuth(),path=usePathname();
 if(!session)return null;
 const grants=new Set(session.identity.permissions);
 const roles=session.identity.roles;
 const links=[
  {label:"Settings",href:"/app/settings",allowed:grants.has("organization.settings.manage")||grants.has("users.read")||grants.has("founders.read")},
  {label:"Team members",href:"/app/team/users",allowed:grants.has("users.read")},
  {label:"Founders",href:"/app/founders",allowed:grants.has("founders.read")},
  {label:"Approvals",href:"/app/approvals",allowed:grants.has("approvals.read")},
  {label:"Integrations",href:"/app/integrations/chatgpt",allowed:roles.some(r=>["FOUNDER","ADMIN","SUPER_ADMIN"].includes(r))},
  {label:"My profile",href:"/app/profile",allowed:true}
 ].filter(link=>link.allowed);
 if(links.length<2)return null;
 return <nav className="aw-v2-tabs" aria-label="Administration workspace sections">
  {links.map(link=><Link href={link.href} key={link.href} aria-current={path===link.href?"page":undefined} className={"aw-v2-tab"+(path===link.href?" aw-v2-tab-active":"")}>{link.label}</Link>)}
 </nav>;
}
