import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { supabase } from '../lib/supabase';
import * as Location from 'expo-location';

const money = value => `${Number(value || 0).toFixed(2)} ج.م`;
const statusNames = {
  pending: 'جديد', accepted: 'تم القبول', preparing: 'قيد التجهيز',
  ready_for_pickup: 'جاهز للاستلام', picked_up: 'تم الاستلام',
  on_the_way: 'في الطريق', delivered: 'تم التسليم', cancelled: 'ملغي'
};
const nextMerchant = { pending: 'accepted', accepted: 'preparing', preparing: 'ready_for_pickup' };
const nextCourier = { ready_for_pickup: 'picked_up', picked_up: 'on_the_way', on_the_way: 'delivered' };

export default function OperationsDashboard({ role, userId }) {
  const [loading, setLoading] = useState(true);
  const [store, setStore] = useState(null);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [couriers, setCouriers] = useState([]);
  const [storeName, setStoreName] = useState('');
  const [storeCategory, setStoreCategory] = useState('مطاعم');
  const [city, setCity] = useState('');
  const [productName, setProductName] = useState('');
  const [productPrice, setProductPrice] = useState('');
  const [productStock, setProductStock] = useState('10');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    if (role === 'merchant') {
      const { data: owned, error: storeError } = await supabase.from('stores')
        .select('id,name,category,city,is_active,verified').eq('owner_id', userId).order('created_at').limit(1);
      if (storeError) Alert.alert('تعذر تحميل متجرك', storeError.message);
      const current = owned?.[0] || null;
      setStore(current);
      if (current) {
        const [p, o] = await Promise.all([
          supabase.from('products').select('id,name,price,stock_quantity,is_available').eq('store_id', current.id).order('created_at', { ascending: false }),
          supabase.from('orders').select('id,order_number,status,total,delivery_address,created_at,order_items(product_name,quantity)').eq('store_id', current.id).order('created_at', { ascending: false }).limit(50)
        ]);
        if (p.error) Alert.alert('تعذر تحميل المنتجات', p.error.message); else setProducts(p.data || []);
        if (o.error) Alert.alert('تعذر تحميل الطلبات', o.error.message); else setOrders(o.data || []);
      }
    } else if (role === 'courier') {
      const { data, error } = await supabase.from('delivery_assignments')
        .select('id,order_id,orders(id,order_number,status,total,delivery_address,stores(name))')
        .eq('courier_id', userId).order('assigned_at', { ascending: false });
      if (error) Alert.alert('تعذر تحميل التوصيلات', error.message);
      else setOrders((data || []).map(item => item.orders).filter(Boolean));
    } else if (role === 'admin') {
      const [o, c] = await Promise.all([
        supabase.from('orders').select('id,order_number,status,total,delivery_address,created_at,stores(name)').order('created_at', { ascending: false }).limit(100),
        supabase.from('profiles').select('id,full_name,phone').eq('role', 'courier').order('full_name')
      ]);
      if (o.error) Alert.alert('تعذر تحميل الطلبات', o.error.message); else setOrders(o.data || []);
      if (c.error) Alert.alert('تعذر تحميل المندوبين', c.error.message); else setCouriers(c.data || []);
    }
    setLoading(false);
  }, [role, userId]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (role !== 'courier') return;
    const activeOrder = orders.find(o => ['picked_up', 'on_the_way'].includes(o.status));
    if (!activeOrder) return;
    let watcher;
    let cancelled = false;
    (async () => {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted || cancelled) return;
      watcher = await Location.watchPositionAsync({
        accuracy: Location.Accuracy.Balanced,
        timeInterval: 15000,
        distanceInterval: 25
      }, async ({ coords }) => {
        const { error } = await supabase.from('courier_locations').insert({
          courier_id: userId,
          order_id: activeOrder.id,
          latitude: coords.latitude,
          longitude: coords.longitude
        });
        if (error) console.warn('تعذر إرسال موقع المندوب', error.message);
      });
    })();
    return () => { cancelled = true; if (watcher) watcher.remove(); };
  }, [role, userId, orders]);


  async function createStore() {
    if (!storeName.trim() || !city.trim()) return Alert.alert('بيانات ناقصة', 'اكتب اسم المتجر والمدينة.');
    setSaving(true);
    const { data, error } = await supabase.from('stores').insert({
      owner_id: userId, name: storeName.trim(), category: storeCategory.trim() || 'متجر',
      city: city.trim(), verified: false, is_active: true
    }).select('id,name,category,city,is_active,verified').single();
    setSaving(false);
    if (error) return Alert.alert('تعذر إنشاء المتجر', error.message);
    setStore(data); setStoreName(''); Alert.alert('تم إنشاء المتجر', 'سيظهر للعملاء بعد مراجعة الإدارة.');
    load();
  }

  async function createProduct() {
    if (!store) return;
    const price = Number(productPrice), stock = Number(productStock);
    if (!productName.trim() || !Number.isFinite(price) || price < 0 || !Number.isInteger(stock) || stock < 0)
      return Alert.alert('راجع بيانات المنتج', 'اكتب اسمًا وسعرًا ومخزونًا صحيحًا.');
    setSaving(true);
    const { error } = await supabase.from('products').insert({
      store_id: store.id, name: productName.trim(), price, stock_quantity: stock, is_available: stock > 0
    });
    setSaving(false);
    if (error) return Alert.alert('تعذر إضافة المنتج', error.message);
    setProductName(''); setProductPrice(''); setProductStock('10'); load();
  }

  async function updateStatus(order, status) {
    const { error } = await supabase.from('orders').update({ status, updated_at: new Date().toISOString() }).eq('id', order.id);
    if (error) Alert.alert('تعذر تحديث الطلب', error.message); else load();
  }

  async function assignCourier(order, courier) {
    const { error } = await supabase.from('delivery_assignments').insert({ order_id: order.id, courier_id: courier.id });
    if (error) Alert.alert('تعذر إسناد الطلب', error.message);
    else Alert.alert('تم إسناد الطلب', `تم إسناد الطلب للمندوب ${courier.full_name || courier.phone || ''}`);
  }

  const title = role === 'merchant' ? 'إدارة المتجر' : role === 'courier' ? 'مهام التوصيل' : 'لوحة الإدارة';
  if (loading) return <View style={st.center}><ActivityIndicator color="#e47c19" size="large" /></View>;

  return <ScrollView style={st.root} contentContainerStyle={st.page}>
    <View style={st.top}><Text style={st.title}>{title}</Text><Pressable onPress={load}><Text style={st.refresh}>تحديث ↻</Text></Pressable></View>

    {role === 'merchant' && <>
      {!store ? <View style={st.card}>
        <Text style={st.section}>افتح متجرك على وصلني</Text>
        <TextInput style={st.input} placeholder="اسم المتجر" value={storeName} onChangeText={setStoreName} />
        <TextInput style={st.input} placeholder="القسم: مطاعم / سوبر ماركت / صيدلية" value={storeCategory} onChangeText={setStoreCategory} />
        <TextInput style={st.input} placeholder="المدينة والمحافظة" value={city} onChangeText={setCity} />
        <Pressable style={st.primary} onPress={createStore} disabled={saving}><Text style={st.primaryText}>{saving ? 'جارٍ الحفظ...' : 'إنشاء المتجر'}</Text></Pressable>
      </View> : <>
        <View style={st.card}><Text style={st.section}>{store.name}</Text><Text style={st.meta}>{store.city} · {store.category}</Text><Text style={st.meta}>{store.verified ? 'متجر موثّق' : 'حساب المتجر ينتظر مراجعة الإدارة'}</Text></View>
        <View style={st.card}>
          <Text style={st.section}>إضافة منتج</Text>
          <TextInput style={st.input} placeholder="اسم المنتج" value={productName} onChangeText={setProductName} />
          <TextInput style={st.input} placeholder="السعر بالجنيه" keyboardType="decimal-pad" value={productPrice} onChangeText={setProductPrice} />
          <TextInput style={st.input} placeholder="الكمية في المخزون" keyboardType="number-pad" value={productStock} onChangeText={setProductStock} />
          <Pressable style={st.primary} onPress={createProduct} disabled={saving}><Text style={st.primaryText}>{saving ? 'جارٍ الحفظ...' : 'إضافة المنتج'}</Text></Pressable>
        </View>
        <Text style={st.section}>منتجات متجرك ({products.length})</Text>
        {products.map(p => <View style={st.card} key={p.id}><Text style={st.item}>{p.name}</Text><Text style={st.meta}>{money(p.price)} · المخزون: {p.stock_quantity}</Text></View>)}
      </>}
      <Text style={st.section}>طلبات المتجر ({orders.length})</Text>
      {orders.map(o => <View style={st.card} key={o.id}>
        <Text style={st.item}>طلب #{o.order_number} · {money(o.total)}</Text><Text style={st.meta}>{statusNames[o.status] || o.status} · {o.delivery_address}</Text>
        {(o.order_items || []).map((line, i) => <Text style={st.meta} key={i}>{line.product_name} × {line.quantity}</Text>)}
        {nextMerchant[o.status] && <Pressable style={st.primary} onPress={() => updateStatus(o, nextMerchant[o.status])}><Text style={st.primaryText}>تحديث الحالة إلى: {statusNames[nextMerchant[o.status]]}</Text></Pressable>}
      </View>)}
    </>}

    {role === 'courier' && <>
      <View style={st.card}><Text style={st.section}>التوصيلات المسندة إليك</Text><Text style={st.meta}>حدّث حالة الطلب بعد كل خطوة. عند استلام الطلب يبدأ إرسال موقعك أثناء فتح التطبيق.</Text></View>
      {orders.map(o => <View style={st.card} key={o.id}>
        <Text style={st.item}>طلب #{o.order_number} · {money(o.total)}</Text><Text style={st.meta}>{o.stores?.name || 'المتجر'} · {o.delivery_address}</Text><Text style={st.meta}>الحالة: {statusNames[o.status] || o.status}</Text>
        {nextCourier[o.status] && <Pressable style={st.primary} onPress={() => updateStatus(o, nextCourier[o.status])}><Text style={st.primaryText}>تأكيد: {statusNames[nextCourier[o.status]]}</Text></Pressable>}
      </View>)}
      {!orders.length && <View style={st.card}><Text style={st.meta}>لا توجد طلبات مسندة إليك حاليًا.</Text></View>}
    </>}

    {role === 'admin' && <>
      <View style={st.stats}><View style={st.stat}><Text style={st.statNum}>{orders.length}</Text><Text style={st.meta}>الطلبات الظاهرة</Text></View><View style={st.stat}><Text style={st.statNum}>{couriers.length}</Text><Text style={st.meta}>المندوبون</Text></View></View>
      <Text style={st.section}>إدارة الطلبات</Text>
      {orders.map(o => <View style={st.card} key={o.id}>
        <Text style={st.item}>طلب #{o.order_number} · {money(o.total)}</Text><Text style={st.meta}>{o.stores?.name || 'المتجر'} · {statusNames[o.status] || o.status}</Text><Text style={st.meta}>{o.delivery_address}</Text>
        {couriers.length > 0 && ['ready_for_pickup','pending','accepted','preparing'].includes(o.status) && <View style={st.courierRow}>{couriers.map(c => <Pressable key={c.id} style={st.smallButton} onPress={() => assignCourier(o,c)}><Text style={st.smallText}>إسناد إلى {c.full_name || 'مندوب'}</Text></Pressable>)}</View>}
        {o.status !== 'cancelled' && o.status !== 'delivered' && <Pressable style={st.primary} onPress={() => updateStatus(o, 'cancelled')}><Text style={st.primaryText}>إلغاء الطلب</Text></Pressable>}
      </View>)}
    </>}
  </ScrollView>;
}

const st = StyleSheet.create({
  root:{flex:1,backgroundColor:'#f6f7f9'}, page:{padding:16,paddingBottom:32},
  center:{flex:1,alignItems:'center',justifyContent:'center',backgroundColor:'#f6f7f9'},
  top:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginBottom:16},
  title:{fontSize:22,fontWeight:'900',color:'#183957'}, refresh:{color:'#d87516',fontWeight:'bold'},
  section:{fontSize:17,fontWeight:'bold',color:'#183957',textAlign:'right',marginTop:14,marginBottom:10},
  card:{backgroundColor:'#fff',borderRadius:15,padding:15,marginBottom:11},
  item:{fontSize:15,fontWeight:'bold',color:'#20354a',textAlign:'right'},
  meta:{fontSize:12,color:'#75808c',textAlign:'right',marginTop:6,lineHeight:19},
  input:{backgroundColor:'#f6f7f9',borderRadius:11,padding:13,textAlign:'right',marginTop:9,color:'#20354a'},
  primary:{backgroundColor:'#e47c19',padding:13,borderRadius:11,alignItems:'center',marginTop:11},
  primaryText:{color:'#fff',fontWeight:'bold'},
  stats:{flexDirection:'row',gap:10}, stat:{flex:1,backgroundColor:'#fff',padding:18,borderRadius:14,alignItems:'center'},
  statNum:{fontSize:25,fontWeight:'900',color:'#e47c19'}, courierRow:{flexDirection:'row',flexWrap:'wrap',gap:7,marginTop:10},
  smallButton:{backgroundColor:'#edf3f8',padding:9,borderRadius:9},smallText:{fontSize:11,color:'#183957',fontWeight:'bold'}
});
