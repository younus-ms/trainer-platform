// خادم LLM وهمي للتصوير فقط (يرد بقوالب جاهزة، مش نموذج حقيقي)
const http=require('http');
http.createServer((req,res)=>{let b='';req.on('data',c=>b+=c);req.on('end',()=>{
 if(req.url.endsWith('/models')){res.end('{"data":[]}');return}
 const m=JSON.parse(b).messages,u=m[m.length-1].content;let content;
 if(u.startsWith('احتياج')){const arr=JSON.parse(u.slice(u.indexOf('المدربون: ')+10));
  content=JSON.stringify({summary:'دي أنسب ترشيحات لهدفك وميزانيتك.',picks:arr.slice(0,3).map(t=>({id:t.id,reason:`${t.headline} بتقييم ${t.rating??'جديد'} وسعر ${t.price_egp} جنيه للساعة، ومهاراته تناسب اللي طلبته.`}))})}
 else content='١) افتح ساعات المساء في الأيام الأعلى طلبا بدل التوزيع على كل الأسبوع.\n٢) لو نسبة الامتلاء عالية ارفع السعر ١٠٪ تدريجيا.\n٣) انقل الساعات الفاضية لأوقات الطلب.\n٤) اطلب تقييم من كل متدرب بعد الجلسة.';
 res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{message:{content}}]}))})}).listen(11500,'127.0.0.1');
