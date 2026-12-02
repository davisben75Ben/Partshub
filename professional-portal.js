// PartsHub Professional API.
// Authentication: Cloudflare Access JWT (verified against the configured team JWKS).
// Storage: D1 binding PARTSHUB_DB.
// Billing: Stripe Checkout subscriptions + signed webhooks.
// No credentials or card data are stored by PartsHub.

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const clean = (value, max = 160) => typeof value === "string" ? value.trim().slice(0, max) : "";
const validEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
const uuid = () => crypto.randomUUID();
const b64url = value => btoa(String.fromCharCode(...new Uint8Array(value))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const decodeB64url = value => {
  const normalized = value.replace(/-/g,"+").replace(/_/g,"/");
  return Uint8Array.from(atob(normalized + "=".repeat((4-normalized.length%4)%4)), c => c.charCodeAt(0));
};
const sha256 = async value => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
const equalBytes = (a,b) => a.length === b.length && a.every((v,i) => v === b[i]);

async function accessIdentity(request, env) {
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) throw new Error("access_not_configured");
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token) throw new Error("login_required");
  const pieces = token.split(".");
  if (pieces.length !== 3) throw new Error("invalid_access_token");
  const header = JSON.parse(new TextDecoder().decode(decodeB64url(pieces[0])));
  const claims = JSON.parse(new TextDecoder().decode(decodeB64url(pieces[1])));
  if (header.alg !== "RS256" || !header.kid) throw new Error("invalid_access_token");
  const issuer = env.ACCESS_TEAM_DOMAIN.replace(/\/$/,"");
  if (claims.iss !== issuer || !(Array.isArray(claims.aud) ? claims.aud : [claims.aud]).includes(env.ACCESS_AUD)) throw new Error("invalid_access_token");
  const now = Math.floor(Date.now()/1000);
  if (!Number.isFinite(claims.exp) || claims.exp <= now || (claims.nbf && claims.nbf > now+60)) throw new Error("expired_access_token");
  const jwksUrl = issuer + "/cdn-cgi/access/certs";
  const jwksResponse = await fetch(jwksUrl, { headers: { "accept": "application/json" } });
  if (!jwksResponse.ok) throw new Error("identity_provider_unavailable");
  const jwks = await jwksResponse.json();
  const jwk = (jwks.keys || []).find(key => key.kid === header.kid && key.kty === "RSA");
  if (!jwk) throw new Error("unknown_access_signing_key");
  const publicKey = await crypto.subtle.importKey("jwk", jwk, { name:"RSASSA-PKCS1-v1_5", hash:"SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", publicKey, decodeB64url(pieces[2]), new TextEncoder().encode(pieces[0]+"."+pieces[1]));
  if (!valid) throw new Error("invalid_access_signature");
  const email = clean(claims.email,254).toLowerCase();
  if (!validEmail(email)) throw new Error("verified_email_required");
  return email;
}
async function requireDb(env) {
  if (!env.PARTSHUB_DB) throw new Error("database_not_configured");
  return env.PARTSHUB_DB;
}
async function membership(db, shopId, email) {
  return db.prepare("SELECT m.shop_id AS shopId,m.role,m.status,s.shop_name AS shopName,s.membership_status AS membershipStatus,s.membership_plan AS membershipPlan FROM professional_members m JOIN professional_shops s ON s.id=m.shop_id WHERE m.shop_id=? AND lower(m.email)=lower(?) AND m.status='active'").bind(shopId,email).first();
}
async function ownerShop(db, shopId, email) {
  const row = await membership(db,shopId,email);
  return row && (row.role === "owner" || row.role === "admin") ? row : null;
}
async function readJson(request) {
  const type = request.headers.get("content-type") || "";
  if (!type.includes("application/json")) throw new Error("json_required");
  const body = await request.json();
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("invalid_body");
  return body;
}
function sameOrigin(request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}
async function createShop(request, env, email) {
  const body = await readJson(request);
  const shopName=clean(body.shopName,120), legalName=clean(body.legalName,160);
  const address=clean(body.addressLine1,180), city=clean(body.city,100);
  const region=clean(body.region,60), postal=clean(body.postalCode,20);
  if (!shopName || !address || !city || !region || !postal) return json({error:"Complete the shop name and address fields."},400);
  const db=await requireDb(env), id=uuid(), memberId=uuid();
  await db.batch([
    db.prepare("INSERT INTO professional_shops (id,shop_name,legal_name,address_line1,city,region,postal_code,owner_email) VALUES (?,?,?,?,?,?,?,?)").bind(id,shopName,legalName||null,address,city,region,postal,email),
    db.prepare("INSERT INTO professional_members (id,shop_id,email,role,status) VALUES (?,?,?,'owner','active')").bind(memberId,id,email)
  ]);
  return json({ok:true,shop:{id,shopName,role:"owner",membershipStatus:"pending"},message:"Shop profile created. Membership is pending until billing is configured and completed."},201);
}
async function getMe(env,email) {
  const db=await requireDb(env);
  const rows=await db.prepare("SELECT s.id AS shopId,s.shop_name AS shopName,s.city,s.region,s.membership_status AS membershipStatus,s.membership_plan AS membershipPlan,m.role,m.status AS memberStatus FROM professional_members m JOIN professional_shops s ON s.id=m.shop_id WHERE lower(m.email)=lower(?) AND m.status='active' ORDER BY s.created_at DESC").bind(email).all();
  return json({email,shops:rows.results||[],billingConfigured:Boolean(env.STRIPE_SECRET_KEY&&env.STRIPE_PRICE_MONTHLY&&env.STRIPE_PRICE_ANNUAL)});
}
async function inviteMember(request,env,email) {
  const body=await readJson(request), shopId=clean(body.shopId,80), invitedEmail=clean(body.email,254).toLowerCase();
  const role=body.role==="admin"?"admin":"employee";
  if (!shopId || !validEmail(invitedEmail)) return json({error:"Enter a valid shop and employee email."},400);
  const db=await requireDb(env);
  if (!await ownerShop(db,shopId,email)) return json({error:"Only a shop owner or administrator can invite employees."},403);
  const tokenBytes=crypto.getRandomValues(new Uint8Array(32)), token=b64url(tokenBytes), tokenHash=await sha256(token);
  const inviteId=uuid(), expiresAt=new Date(Date.now()+7*86400000).toISOString();
  await db.prepare("INSERT INTO professional_invites (id,shop_id,email,token_hash,role,expires_at,created_by) VALUES (?,?,?,?,?,?,?)").bind(inviteId,shopId,invitedEmail,tokenHash,role,expiresAt,email).run();
  const base=(env.PUBLIC_APP_URL||new URL(request.url).origin).replace(/\/$/,"");
  return json({ok:true,inviteUrl:base+"/professional.html?invite="+encodeURIComponent(token),expiresAt,message:"Share this one-time invitation link with the named employee. PartsHub does not send email yet."},201);
}
async function acceptInvite(request,env,email) {
  const body=await readJson(request), token=clean(body.token,160);
  if (!token) return json({error:"Invitation token is required."},400);
  const db=await requireDb(env), tokenHash=await sha256(token);
  const invite=await db.prepare("SELECT id,shop_id AS shopId,email,role,expires_at AS expiresAt,accepted_at AS acceptedAt FROM professional_invites WHERE token_hash=?").bind(tokenHash).first();
  if (!invite || invite.acceptedAt || Date.parse(invite.expiresAt)<=Date.now()) return json({error:"This invitation is invalid, expired, or already used."},410);
  if (invite.email.toLowerCase()!==email) return json({error:"Sign in with the email address this invitation was sent to."},403);
  await db.batch([
    db.prepare("INSERT INTO professional_members (id,shop_id,email,role,status) VALUES (?,?,?,?, 'active') ON CONFLICT(shop_id,email) DO UPDATE SET role=excluded.role,status='active'").bind(uuid(),invite.shopId,email,invite.role),
    db.prepare("UPDATE professional_invites SET accepted_at=CURRENT_TIMESTAMP WHERE id=? AND accepted_at IS NULL").bind(invite.id)
  ]);
  return json({ok:true,shopId:invite.shopId,message:"You have joined the shop account."});
}
async function checkout(request,env,email) {
  const body=await readJson(request), shopId=clean(body.shopId,80), plan=body.plan==="monthly"?"monthly":body.plan==="annual"?"annual":null;
  if (!shopId || !plan) return json({error:"Choose a shop and a valid membership plan."},400);
  if (!env.STRIPE_SECRET_KEY || !env.STRIPE_PRICE_MONTHLY || !env.STRIPE_PRICE_ANNUAL) return json({error:"Membership checkout is not configured yet."},503);
  const db=await requireDb(env), shop=await ownerShop(db,shopId,email);
  if (!shop) return json({error:"Only the shop owner or administrator can manage membership."},403);
  const origin=(env.PUBLIC_APP_URL||new URL(request.url).origin).replace(/\/$/,"");
  const form=new URLSearchParams();
  form.set("mode","subscription");
  form.set("line_items[0][price]",plan==="monthly"?env.STRIPE_PRICE_MONTHLY:env.STRIPE_PRICE_ANNUAL);
  form.set("line_items[0][quantity]","1");
  form.set("customer_email",email);
  form.set("client_reference_id",shopId);
  form.set("metadata[shop_id]",shopId);
  form.set("metadata[plan]",plan);
  form.set("subscription_data[metadata][shop_id]",shopId);
  form.set("subscription_data[metadata][plan]",plan);
  form.set("success_url",origin+"/professional.html?checkout=success");
  form.set("cancel_url",origin+"/professional.html?checkout=cancel");
  const response=await fetch("https://api.stripe.com/v1/checkout/sessions",{method:"POST",headers:{authorization:"Bearer "+env.STRIPE_SECRET_KEY,"content-type":"application/x-www-form-urlencoded"},body:form});
  const result=await response.json();
  if (!response.ok || !result.url) return json({error:"Stripe could not create the checkout session."},502);
  await db.prepare("UPDATE professional_shops SET membership_plan=?,membership_status='incomplete',updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(plan,shopId).run();
  return json({ok:true,checkoutUrl:result.url});
}
async function verifyStripeSignature(raw,header,secret) {
  if (!header || !secret) return false;
  const parts=header.split(",").map(x=>x.split("="));
  const timestamp=parts.find(x=>x[0]==="t")?.[1];
  const signatures=parts.filter(x=>x[0]==="v1").map(x=>x[1]);
  if (!timestamp || Math.abs(Date.now()/1000-Number(timestamp))>300 || !signatures.length) return false;
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const expected=new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(timestamp+"."+raw)));
  const expectedHex=Array.from(expected,b=>b.toString(16).padStart(2,"0")).join("");
  return signatures.some(sig=>sig.length===expectedHex.length && equalBytes(new TextEncoder().encode(sig),new TextEncoder().encode(expectedHex)));
}
async function stripeWebhook(request,env) {
  if (!env.STRIPE_WEBHOOK_SECRET) return json({error:"Webhook is not configured."},503);
  const raw=await request.text();
  if (!await verifyStripeSignature(raw,request.headers.get("stripe-signature"),env.STRIPE_WEBHOOK_SECRET)) return json({error:"Invalid webhook signature."},400);
  let event; try { event=JSON.parse(raw); } catch { return json({error:"Invalid event body."},400); }
  const db=await requireDb(env);
  const seen=await db.prepare("SELECT event_id FROM professional_webhook_events WHERE event_id=?").bind(event.id).first();
  if (seen) return json({received:true,duplicate:true});
  const obj=event.data?.object||{};
  if (event.type==="checkout.session.completed") {
    const shopId=obj.metadata?.shop_id||obj.client_reference_id;
    if (shopId) await db.prepare("UPDATE professional_shops SET stripe_customer_id=?,stripe_subscription_id=?,membership_status='incomplete',updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(obj.customer||null,obj.subscription||null,shopId).run();
  } else if (event.type==="customer.subscription.created" || event.type==="customer.subscription.updated" || event.type==="customer.subscription.deleted") {
    const shopId=obj.metadata?.shop_id;
    if (shopId) {
      const status=event.type==="customer.subscription.deleted"?"canceled":(["active","trialing","past_due","canceled","incomplete"].includes(obj.status)?obj.status:"incomplete");
      const priceId=obj.items?.data?.[0]?.price?.id;
      const plan=priceId && priceId===env.STRIPE_PRICE_MONTHLY?"monthly":priceId && priceId===env.STRIPE_PRICE_ANNUAL?"annual":null;
      await db.prepare("UPDATE professional_shops SET stripe_customer_id=?,stripe_subscription_id=?,membership_status=?,membership_plan=COALESCE(?,membership_plan),updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(obj.customer||null,obj.id||null,status,plan,shopId).run();
    }
  }
  await db.prepare("INSERT INTO professional_webhook_events (event_id,event_type) VALUES (?,?)").bind(event.id,event.type).run();
  return json({received:true});
}
export async function handleProfessional(request,env) {
  const url=new URL(request.url),path=url.pathname;
  if (path==="/api/stripe/webhook" && request.method==="POST") {
    try { return await stripeWebhook(request,env); } catch { return json({error:"Webhook processing failed."},500); }
  }
  if (!path.startsWith("/api/professional/")) return json({error:"Not found"},404);
  if (!["GET","POST"].includes(request.method)) return json({error:"Method not allowed"},405);
  if (request.method==="POST" && !sameOrigin(request)) return json({error:"Cross-origin request rejected."},403);
  let email;
  try { email=await accessIdentity(request,env); }
  catch (error) {
    const code=error.message;
    const status=code==="login_required"?401:code==="access_not_configured"?503:403;
    return json({error:status===401?"Sign in through the PartsHub Professional access portal.":status===503?"Professional sign-in is not configured yet.":"Your sign-in could not be verified."},status);
  }
  try {
    if (path==="/api/professional/me" && request.method==="GET") return await getMe(env,email);
    if (path==="/api/professional/register" && request.method==="POST") return await createShop(request,env,email);
    if (path==="/api/professional/invite" && request.method==="POST") return await inviteMember(request,env,email);
    if (path==="/api/professional/accept-invite" && request.method==="POST") return await acceptInvite(request,env,email);
    if (path==="/api/professional/checkout" && request.method==="POST") return await checkout(request,env,email);
    return json({error:"Not found"},404);
  } catch (error) {
    const message=error.message;
    if (message==="database_not_configured") return json({error:"Professional database is not configured yet."},503);
    if (message==="json_required"||message==="invalid_body") return json({error:"A valid JSON request is required."},400);
    return json({error:"Professional service temporarily unavailable."},500);
  }
}
