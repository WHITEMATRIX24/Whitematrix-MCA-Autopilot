import "dotenv/config";
import { prisma } from "../src/db/prisma.js";
const email=process.argv[2]?.trim().toLowerCase();
try {
 if (!email || process.argv[3]!=="--verified-firm-member") throw new Error("Usage: approve:user -- email --verified-firm-member (verify identity and membership first)");
 const result=await prisma.user.updateMany({where:{email,isActive:false,role:"ca_associate"},data:{isActive:true}});
 console.log(result.count===1?"Account activated.":"No eligible inactive associate found.");
} catch(e){console.error(e instanceof Error?e.message:"Approval failed");process.exitCode=1;}
finally{await prisma.$disconnect();}
