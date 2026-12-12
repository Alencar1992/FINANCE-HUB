import { supabase } from "../../lib/supabase";

async function requireData(request) {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}

export async function fetchDeliveryPlatforms(ownerId) {
  const platforms = [];
  const pageSize = 500;
  for (let from = 0; ; from += pageSize) {
    const page = await requireData(supabase.from("delivery_platforms")
      .select("id,name,active").eq("owner_id", ownerId).order("name").order("id").range(from, from + pageSize - 1));
    platforms.push(...page);
    if (page.length < pageSize) return platforms;
  }
}

export function fetchDeliveryDays(ownerId, { start, end }) {
  return requireData(supabase.from("delivery_days")
    .select("id,revision,work_date,distance_km,efficiency_km_l,fuel_price,delivery_earnings(platform_id,gross_amount)")
    .eq("owner_id", ownerId).gte("work_date", start).lte("work_date", end).order("work_date", { ascending: false }));
}

export function saveDeliveryDay(previous, day) {
  return requireData(supabase.rpc("save_delivery_day", {
    p_day_id: previous?.id ?? null,
    p_revision: previous?.revision ?? null,
    p_work_date: day.date,
    p_distance_km: day.distance,
    p_efficiency_km_l: day.efficiency,
    p_fuel_price: day.price,
    p_earnings: day.earnings,
  }));
}

export function saveDeliveryPlatform(ownerId, id, values) {
  const table = supabase.from("delivery_platforms");
  const request = id
    ? table.update(values).eq("owner_id", ownerId).eq("id", id)
    : table.insert({ owner_id: ownerId, name: values.name });
  return requireData(request.select("id,name,active").single());
}
