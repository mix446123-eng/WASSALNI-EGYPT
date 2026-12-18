import React, { useEffect, useMemo, useState } from 'react';
import {
  SafeAreaView, View, Text, ScrollView, Pressable, StyleSheet, StatusBar,
  ActivityIndicator, Alert, TextInput, RefreshControl, Linking
} from 'react-native';
import { supabase } from './src/lib/supabase';
import OperationsDashboard from './src/screens/OperationsDashboard';
import PlacesMap from './src/components/PlacesMap';

const categories = [
  { label: 'الكل', value: 'all', icon: '✨' },
  { label: 'مطاعم', value: 'restaurant', icon: '🍔' },
  { label: 'سوبر ماركت', value: 'supermarket', icon: '🛒' },
  { label: 'صيدليات', value: 'pharmacy', icon: '💊' },
  { label: 'كافيهات', value: 'cafe', icon: '☕' },
];

const money = value => `${Number(value || 0).toFixed(2)} ج.م`;

function BrandMark({ compact = false }) {
  return (
    <View style={[s.logoMark, compact && s.logoMarkSmall]}>
      <Text style={[s.logoArrow, compact && s.logoArrowSmall]}>↗</Text>
      <View style={[s.logoDot, compact && s.logoDotSmall]} />
    </View>
  );
}

export default function App() {
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [authMode, setAuthMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [screen, setScreen] = useState('home');
  const [profileRole, setProfileRole] = useState('customer');
  const [stores, setStores] = useState([]);
  const [products, setProducts] = useState([]);
  const [selectedStore, setSelectedStore] = useState(null);
  const [category, setCategory] = useState('all');
  const [cart, setCart] = useState([]);
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [orders, setOrders] = useState([]);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    let mounted = true;
    const handleAuthLink = async (url) => {
      if (!url || !url.startsWith('wassalni://auth/callback')) return;
      try {
        const queryString = url.includes('?') ? url.split('?')[1].split('#')[0] : '';
        const params = new URLSearchParams(queryString);
        const tokenHash = params.get('token_hash');
        const type = params.get('type') || 'signup';
        if (tokenHash) {
          const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
          if (error) Alert.alert('تعذر تأكيد البريد', error.message);
          else Alert.alert('تم تأكيد بريدك الإلكتروني', 'تقدر تسجل الدخول دلوقتي.');
          return;
        }
        const fragment = url.includes('#') ? url.split('#')[1] : '';
        const tokens = new URLSearchParams(fragment);
        const accessToken = tokens.get('access_token');
        const refreshToken = tokens.get('refresh_token');
        if (accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
          if (error) Alert.alert('تعذر إكمال تسجيل الدخول', error.message);
        }
      } catch (e) {
        Alert.alert('تعذر تأكيد البريد', 'افتح رابط التأكيد مرة أخرى بعد تثبيت آخر تحديث للتطبيق.');
      }
    };
    supabase.auth.getSession().then(({ data }) => {
      if (mounted) {
        setSession(data.session);
        setAuthReady(true);
      }
    });
    Linking.getInitialURL().then(handleAuthLink);
    const linkListener = Linking.addEventListener('url', ({ url }) => handleAuthLink(url));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) {
        setCart([]);
        setOrders([]);
      }
    });
    return () => {
      mounted = false;
      linkListener.remove();
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!session) { setProfileRole('customer'); return; }
    let active = true;
    supabase.from('profiles').select('role').eq('id', session.user.id).single().then(({ data, error }) => {
      if (active && !error && data?.role) setProfileRole(data.role);
    });
    loadStores();
    return () => { active = false; };
  }, [session]);

  async function loadStores() {
    setRefreshing(true);
    const { data, error } = await supabase
      .from('stores')
      .select('id,name,description,category,city,address_text,image_url,verified')
      .eq('is_active', true)
      .eq('verified', true)
      .order('verified', { ascending: false })
      .order('name');
    if (error) Alert.alert('تعذر تحميل المتاجر', error.message);
    else setStores(data || []);
    setRefreshing(false);
  }

  async function loadProducts(store) {
    setSelectedStore(store);
    setBusy(true);
    const { data, error } = await supabase
      .from('products')
      .select('id,store_id,name,description,price,image_url,stock_quantity,is_available')
      .eq('store_id', store.id)
      .eq('is_available', true)
      .gt('stock_quantity', 0)
      .order('name');
    if (error) Alert.alert('تعذر تحميل المنتجات', error.message);
    else setProducts(data || []);
    setBusy(false);
    setScreen('store');
  }

  async function loadOrders() {
    if (!session) return;
    setBusy(true);
    const { data, error } = await supabase
      .from('orders')
      .select('id,order_number,status,total,created_at,delivery_address,stores(name),order_items(product_name,quantity,line_total),courier_locations(latitude,longitude,recorded_at)')
      .eq('customer_id', session.user.id)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) Alert.alert('تعذر تحميل الطلبات', error.message);
    else setOrders(data || []);
    setBusy(false);
    setScreen('orders');
  }

  useEffect(() => {
    if (!session || screen !== 'orders') return;
    const channel = supabase.channel('customer-courier-location')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'courier_locations' }, payload => {
        setOrders(current => current.map(order => order.id === payload.new.order_id
          ? { ...order, courier_locations: [payload.new] } : order));
      }).subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [session, screen]);

  async function submitAuth() {
    if (!email.trim() || password.length < 6) {
      Alert.alert('راجع البيانات', 'اكتب بريدك الإلكتروني وكلمة مرور من 6 أحرف على الأقل.');
      return;
    }
    if (authMode === 'signup' && !fullName.trim()) {
      Alert.alert('الاسم مطلوب', 'اكتب اسمك بالكامل.');
      return;
    }
    setAuthBusy(true);
    let result;
    try {
      result = authMode === 'signup'
        ? await supabase.auth.signUp({
            email: email.trim().toLowerCase(),
            password,
            options: { data: { full_name: fullName.trim() }, emailRedirectTo: 'wassalni://auth/callback' }
          })
        : await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    } catch (e) {
      setAuthBusy(false);
      Alert.alert('مشكلة في الاتصال', 'تعذر الاتصال بخدمة الحسابات. تأكد من الإنترنت وحاول لاحقًا.');
      return;
    }
    setAuthBusy(false);
    if (result.error) {
      const code = result.error.code || '';
      const message = result.error.message || '';
      if (code === 'over_email_send_rate_limit' || /email rate limit/i.test(message)) {
        Alert.alert('انتظر قليلًا قبل إعادة المحاولة', 'خدمة البريد أوقفت إرسال رسائل التأكيد مؤقتًا بسبب تكرار الطلبات. لا تضغط إنشاء حساب مرات متتالية؛ انتظر ساعة تقريبًا ثم حاول مرة واحدة.');
      } else if (code === 'invalid_credentials' || /invalid login credentials/i.test(message)) {
        Alert.alert('بيانات الدخول غير صحيحة', authMode === 'login'
          ? 'البريد الإلكتروني أو كلمة المرور غير مطابقين. لو دي أول مرة، ارجع إلى «إنشاء حساب جديد» واستخدم نفس البريد وكلمة المرور اللذين سجلت بهما.'
          : 'هذا البريد قد يكون مسجلًا بالفعل. انتقل إلى تسجيل الدخول واستخدم كلمة المرور التي أنشأت بها الحساب.');
      } else if (code === 'email_not_confirmed') {
        Alert.alert('أكد بريدك الإلكتروني أولًا', 'افتح رسالة التأكيد في بريدك، واضغط رابط التأكيد، ثم ارجع وسجّل الدخول.');
      } else {
        Alert.alert('تعذر إكمال العملية', message || 'حاول مرة أخرى لاحقًا.');
      }
      return;
    }
    if (authMode === 'signup' && result.data.user && result.data.user.identities?.length === 0) {
      Alert.alert('الحساب موجود بالفعل', 'هذا البريد مسجل من قبل. انتقل إلى تسجيل الدخول بدل إنشاء حساب جديد.');
      setAuthMode('login');
    } else if (authMode === 'signup' && !result.data.session) {
      Alert.alert('راجع بريدك الإلكتروني', 'تم إرسال طلب إنشاء الحساب. افتح رسالة التأكيد مرة واحدة فقط، ثم ارجع إلى التطبيق وسجّل الدخول.');
      setAuthMode('login');
    }
  }

  function addToCart(product) {
    if (cart.length && cart[0].store_id !== product.store_id) {
      Alert.alert('طلب واحد في كل مرة', 'افرغ السلة قبل إضافة منتجات من متجر آخر.');
      return;
    }
    setCart(current => {
      const found = current.find(item => item.id === product.id);
      if (found) return current.map(item => item.id === product.id
        ? { ...item, quantity: Math.min(item.quantity + 1, product.stock_quantity) } : item);
      return [...current, { ...product, quantity: 1 }];
    });
    Alert.alert('اتضاف للسلة', product.name);
  }

  function changeQuantity(productId, delta) {
    setCart(current => current
      .map(item => item.id === productId
        ? { ...item, quantity: Math.max(0, Math.min(item.quantity + delta, item.stock_quantity)) }
        : item)
      .filter(item => item.quantity > 0));
  }

  const subtotal = useMemo(
    () => cart.reduce((sum, item) => sum + Number(item.price) * item.quantity, 0),
    [cart]
  );

  async function checkout() {
    if (!session) return Alert.alert('سجّل الدخول أولًا');
    if (!cart.length) return Alert.alert('السلة فارغة');
    if (!address.trim()) return Alert.alert('عنوان التوصيل مطلوب', 'اكتب العنوان بالتفصيل.');
    setBusy(true);
    const { data, error } = await supabase.rpc('create_cod_order', {
      p_store_id: cart[0].store_id,
      p_delivery_address: address.trim(),
      p_delivery_latitude: null,
      p_delivery_longitude: null,
      p_items: cart.map(item => ({ product_id: item.id, quantity: item.quantity })),
      p_customer_note: note.trim() || null,
      p_address_id: null
    });
    setBusy(false);
    if (error) {
      Alert.alert('لم يتم تأكيد الطلب', error.message);
      return;
    }
    setCart([]);
    setAddress('');
    setNote('');
    Alert.alert('تم استلام طلبك', 'رقم الطلب: ' + String(data).slice(0, 8) + '\nالدفع عند الاستلام.');
    loadOrders();
  }

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) Alert.alert('تعذر تسجيل الخروج', error.message);
    else setScreen('home');
  }

  if (!authReady) return <SafeAreaView style={s.safe}><ActivityIndicator size="large" color="#e47c19" /></SafeAreaView>;

  if (!session) return (
    <SafeAreaView style={s.safe}>
      <StatusBar barStyle="dark-content" backgroundColor="#fff" />
      <ScrollView contentContainerStyle={s.authPage} keyboardShouldPersistTaps="handled">
        <View style={s.brandLockup}><BrandMark /><View><Text style={s.brand}>وصلني <Text style={s.brand2}>مصر</Text></Text><Text style={s.brandTag}>اطلبها.. توصلك</Text></View></View>
        <Text style={s.tagline}>طلبك علينا.. ويوصلك لحد عندك</Text>
        <View style={s.authCard}>
          <Text style={s.title}>{authMode === 'login' ? 'أهلاً بعودتك' : 'أنشئ حسابك'}</Text>
          <Text style={s.muted}>سجّل دخولك عشان تطلب من المتاجر القريبة منك.</Text>
          {authMode === 'signup' && <TextInput style={s.input} placeholder="الاسم بالكامل" value={fullName} onChangeText={setFullName} />}
          <TextInput style={s.input} placeholder="البريد الإلكتروني" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
          <TextInput style={s.input} placeholder="كلمة المرور (6 أحرف على الأقل)" value={password} onChangeText={setPassword} secureTextEntry />
          <Pressable style={s.primary} onPress={submitAuth} disabled={authBusy}>
            {authBusy ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryText}>{authMode === 'login' ? 'تسجيل الدخول' : 'إنشاء حساب جديد'}</Text>}
          </Pressable>
          <Pressable onPress={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')}>
            <Text style={s.link}>{authMode === 'login' ? 'مستخدم جديد؟ أنشئ حسابًا' : 'عندك حساب؟ سجّل دخولك'}</Text>
          </Pressable>
        </View>
        <Text style={s.footerNote}>التسجيل حقيقي عبر Supabase. قد يطلب منك تأكيد بريدك الإلكتروني.</Text>
      </ScrollView>
    </SafeAreaView>
  );

  const visibleStores = category === 'all'
    ? stores
    : stores.filter(store => (store.category || '').toLowerCase().includes(category));

  return (
    <SafeAreaView style={s.safe}>
      <StatusBar barStyle="dark-content" backgroundColor="#fff" />
      <View style={s.header}>
        <View style={s.headerBrand}><BrandMark compact /><View><Text style={s.brandSmall}>وصلني <Text style={s.brand2}>مصر</Text></Text><Text style={s.sub}>أهلاً {session.user.user_metadata?.full_name || session.user.email}</Text></View></View>
        <Pressable style={s.cartBadge} onPress={() => setScreen('cart')}><Text style={s.cartBadgeText}>🛒 {cart.reduce((n, i) => n + i.quantity, 0)}</Text></Pressable>
      </View>

      {screen === 'home' && <ScrollView contentContainerStyle={s.page} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={loadStores} />}>
        <View style={s.hero}><Text style={s.heroTitle}>كل احتياجاتك في مكان واحد</Text><Text style={s.heroText}>اطلب من المتاجر المسجلة في وصلني مصر</Text><Text style={s.heroEmoji}>🛵</Text></View>
        <Text style={s.heading}>اختار القسم</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.categoryRow}>
          {categories.map(item => <Pressable key={item.value} onPress={() => setCategory(item.value)} style={[s.category, category === item.value && s.categoryActive]}><Text style={s.catText}>{item.icon} {item.label}</Text></Pressable>)}
        </ScrollView>
        <View style={s.sectionRow}><Text style={s.heading}>المتاجر المتاحة</Text><Text style={s.muted}>{stores.length} متجر</Text></View>
        {visibleStores.length === 0 && <View style={s.empty}><Text style={s.emptyTitle}>لسه مفيش متاجر مضافة</Text><Text style={s.muted}>المتاجر الحقيقية هتظهر هنا بعد تسجيل التجار وإضافة منتجاتهم.</Text></View>}
        {visibleStores.map(store => <Pressable key={store.id} style={s.storeCard} onPress={() => loadProducts(store)}>
          <View style={s.storeIcon}><Text style={{fontSize:28}}>🏬</Text></View>
          <View style={{flex:1}}><Text style={s.storeName}>{store.name}</Text><Text style={s.storeMeta}>{store.category} · {store.city}</Text><Text style={s.storeMeta}>{store.verified ? 'متجر موثّق' : ''}</Text></View>
          <Text style={s.arrow}>‹</Text>
        </Pressable>)}
      </ScrollView>}

      {screen === 'store' && <ScrollView contentContainerStyle={s.page}>
        <Pressable onPress={() => setScreen('home')}><Text style={s.link}>‹ رجوع للمتاجر</Text></Pressable>
        <Text style={s.heading}>{selectedStore?.name || 'المنتجات'}</Text>
        {busy ? <ActivityIndicator color="#e47c19" /> : products.length === 0
          ? <View style={s.empty}><Text style={s.emptyTitle}>لا توجد منتجات متاحة حاليًا</Text></View>
          : products.map(product => <View key={product.id} style={s.productCard}>
            <View style={s.productEmoji}><Text style={{fontSize:27}}>🛍️</Text></View>
            <View style={{flex:1}}><Text style={s.storeName}>{product.name}</Text><Text style={s.storeMeta}>{product.description || 'منتج من المتجر'}</Text><Text style={s.price}>{money(product.price)}</Text><Text style={s.storeMeta}>المتاح: {product.stock_quantity}</Text></View>
            <Pressable style={s.addButton} onPress={() => addToCart(product)}><Text style={s.addText}>+ أضف</Text></Pressable>
          </View>)}
      </ScrollView>}

      {screen === 'cart' && <ScrollView contentContainerStyle={s.page}>
        <Text style={s.heading}>سلة المشتريات</Text>
        {!cart.length && <View style={s.empty}><Text style={s.emptyTitle}>السلة فاضية</Text><Pressable onPress={() => setScreen('home')}><Text style={s.link}>تصفح المتاجر</Text></Pressable></View>}
        {cart.map(item => <View key={item.id} style={s.cartItem}>
          <View style={{flex:1}}><Text style={s.storeName}>{item.name}</Text><Text style={s.price}>{money(item.price * item.quantity)}</Text></View>
          <View style={s.quantity}><Pressable onPress={() => changeQuantity(item.id, -1)}><Text style={s.qtyButton}>−</Text></Pressable><Text style={s.qtyText}>{item.quantity}</Text><Pressable onPress={() => changeQuantity(item.id, 1)}><Text style={s.qtyButton}>+</Text></Pressable></View>
        </View>)}
        {!!cart.length && <>
          <Text style={s.label}>عنوان التوصيل بالتفصيل</Text>
          <TextInput style={[s.input, s.multiline]} value={address} onChangeText={setAddress} placeholder="المحافظة، المدينة، الشارع، رقم العقار..." multiline />
          <Text style={s.label}>ملاحظات للمندوب (اختياري)</Text>
          <TextInput style={s.input} value={note} onChangeText={setNote} placeholder="أي تعليمات إضافية" />
          <View style={s.totalRow}><Text style={s.total}>الإجمالي: {money(subtotal)}</Text><Text style={s.muted}>التوصيل يحدده النظام لاحقًا</Text></View>
          <View style={s.notice}><Text style={s.noticeText}>الدفع عند الاستلام نقدًا. لا يتم تأكيد الطلب إلا بعد نجاح إنشاءه في قاعدة البيانات والتحقق من المخزون.</Text></View>
          <Pressable style={s.primary} onPress={checkout} disabled={busy}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryText}>تأكيد الطلب - الدفع عند الاستلام</Text>}</Pressable>
        </>}
      </ScrollView>}

      {screen === 'orders' && <ScrollView contentContainerStyle={s.page}>
        <Text style={s.heading}>طلباتي</Text>
        {busy && <ActivityIndicator color="#e47c19" />}
        {!orders.length && !busy && <View style={s.empty}><Text style={s.emptyTitle}>مفيش طلبات لسه</Text></View>}
        {orders.map(order => <View key={order.id} style={s.orderCard}>
          <Text style={s.storeName}>طلب رقم #{order.order_number}</Text>
          <Text style={s.storeMeta}>{order.stores?.name || 'المتجر'} · {new Date(order.created_at).toLocaleString('ar-EG')}</Text>
          <Text style={s.price}>{money(order.total)}</Text>
          <Text style={s.status}>الحالة: {order.status}</Text>
          {!!order.courier_locations?.length && <><Text style={s.storeMeta}>آخر موقع للمندوب على الخريطة</Text><View style={s.trackingMap}><PlacesMap latitude={Number(order.courier_locations[0].latitude)} longitude={Number(order.courier_locations[0].longitude)} markerLabel="موقع المندوب" /></View></>}
          {(order.order_items || []).map((line, index) => <Text key={index} style={s.storeMeta}>{line.product_name} × {line.quantity}</Text>)}
        </View>)}
        <Pressable style={s.secondary} onPress={loadOrders}><Text style={s.secondaryText}>تحديث الطلبات</Text></Pressable>
      </ScrollView>}

      {screen === 'operations' && profileRole !== 'customer' && <OperationsDashboard role={profileRole} userId={session.user.id} />}

      {screen === 'account' && <View style={s.page}>
        <Text style={s.heading}>حسابي</Text>
        <View style={s.authCard}><Text style={s.storeName}>{session.user.user_metadata?.full_name || 'عميل وصلني'}</Text><Text style={s.muted}>{session.user.email}</Text><Text style={s.storeMeta}>معرّف الحساب: {session.user.id.slice(0, 8)}…</Text></View>
        <Pressable style={s.secondary} onPress={signOut}><Text style={s.secondaryText}>تسجيل الخروج</Text></Pressable>
      </View>}

      <View style={s.nav}>
        <Pressable onPress={() => setScreen('home')}><Text style={screen === 'home' ? s.navActive : s.navItem}>⌂\nالرئيسية</Text></Pressable>
        <Pressable onPress={() => setScreen('orders')}><Text style={screen === 'orders' ? s.navActive : s.navItem}>▤\nطلباتي</Text></Pressable>
        <Pressable onPress={() => setScreen('cart')}><Text style={screen === 'cart' ? s.navActive : s.navItem}>🛒\nالسلة</Text></Pressable>
        <Pressable onPress={() => setScreen('account')}><Text style={screen === 'account' ? s.navActive : s.navItem}>♙\nحسابي</Text></Pressable>
        {profileRole !== 'customer' && <Pressable onPress={() => setScreen('operations')}><Text style={screen === 'operations' ? s.navActive : s.navItem}>⚙\nالإدارة</Text></Pressable>}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe:{flex:1,backgroundColor:'#f6f7f9'},
  page:{padding:18,paddingBottom:28,flexGrow:1},
  authPage:{padding:22,paddingTop:70,flexGrow:1,justifyContent:'center'},
  header:{backgroundColor:'#fff',paddingHorizontal:18,paddingVertical:14,flexDirection:'row',justifyContent:'space-between',alignItems:'center',borderBottomWidth:1,borderColor:'#edf0f3'},
  brandLockup:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:13},
  headerBrand:{flexDirection:'row',alignItems:'center',gap:10},
  logoMark:{width:58,height:58,borderRadius:19,backgroundColor:'#09283d',alignItems:'center',justifyContent:'center',borderWidth:2,borderColor:'#52e5bb'},
  logoMarkSmall:{width:42,height:42,borderRadius:14},
  logoArrow:{fontSize:37,lineHeight:43,fontWeight:'900',color:'#52e5bb',transform:[{rotate:'-8deg'}]},
  logoArrowSmall:{fontSize:27,lineHeight:32},
  logoDot:{position:'absolute',width:8,height:8,borderRadius:4,backgroundColor:'#f08a2b',right:11,top:10},
  logoDotSmall:{width:6,height:6,right:8,top:7},
  brandTag:{fontSize:10,color:'#748391',textAlign:'right',marginTop:2},
  brand:{fontSize:34,fontWeight:'900',color:'#142b49',textAlign:'center'},
  brandSmall:{fontSize:24,fontWeight:'900',color:'#142b49'},
  brand2:{color:'#ef8a24'},
  tagline:{textAlign:'center',color:'#718096',marginTop:7,marginBottom:28},
  sub:{fontSize:11,color:'#77808c',marginTop:3},
  cartBadge:{backgroundColor:'#fff3e6',padding:11,borderRadius:13},
  cartBadgeText:{color:'#a85b12',fontWeight:'bold'},
  hero:{backgroundColor:'#183957',borderRadius:20,padding:20,minHeight:135,marginBottom:22,overflow:'hidden',justifyContent:'center'},
  heroTitle:{fontSize:21,fontWeight:'bold',color:'#fff',textAlign:'right'},
  heroText:{fontSize:13,color:'#dce7ef',textAlign:'right',marginTop:8},
  heroEmoji:{position:'absolute',left:15,bottom:8,fontSize:48},
  heading:{fontSize:19,fontWeight:'bold',color:'#1c2d40',textAlign:'right',marginBottom:13},
  sectionRow:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginTop:20},
  categoryRow:{paddingBottom:12,gap:8},
  category:{backgroundColor:'#fff',paddingHorizontal:15,paddingVertical:12,borderRadius:13},
  categoryActive:{backgroundColor:'#fff0df',borderWidth:1,borderColor:'#e47c19'},
  catText:{fontWeight:'700',color:'#26384d'},
  storeCard:{backgroundColor:'#fff',padding:14,borderRadius:16,marginBottom:11,flexDirection:'row',alignItems:'center',gap:12},
  storeIcon:{width:58,height:58,borderRadius:15,backgroundColor:'#fff3e6',alignItems:'center',justifyContent:'center'},
  storeName:{fontSize:15,fontWeight:'bold',color:'#1c2d40',textAlign:'right'},
  storeMeta:{fontSize:11,color:'#7b8490',textAlign:'right',marginTop:4},
  arrow:{fontSize:28,color:'#e47c19'},
  empty:{backgroundColor:'#fff',padding:22,borderRadius:16,alignItems:'center',marginTop:12,gap:10},
  emptyTitle:{fontSize:16,fontWeight:'bold',color:'#26384d'},
  muted:{fontSize:11,color:'#87909a',textAlign:'right',marginVertical:5},
  authCard:{backgroundColor:'#fff',padding:20,borderRadius:20,marginTop:22,gap:12},
  title:{fontSize:22,fontWeight:'bold',color:'#1c2d40',textAlign:'right'},
  input:{backgroundColor:'#f7f8fa',borderWidth:1,borderColor:'#e5e9ee',borderRadius:12,padding:13,textAlign:'right',color:'#26384d',fontSize:14},
  multiline:{minHeight:90,textAlignVertical:'top'},
  primary:{backgroundColor:'#e47c19',borderRadius:13,padding:15,alignItems:'center',marginTop:8},
  primaryText:{color:'#fff',fontWeight:'bold',fontSize:14},
  link:{color:'#d87516',fontWeight:'bold',textAlign:'center',marginTop:14},
  footerNote:{textAlign:'center',color:'#87909a',fontSize:11,marginTop:18,lineHeight:18},
  productCard:{backgroundColor:'#fff',padding:13,borderRadius:15,marginBottom:10,flexDirection:'row',alignItems:'center',gap:10},
  productEmoji:{width:52,height:52,borderRadius:14,backgroundColor:'#f1f5f8',alignItems:'center',justifyContent:'center'},
  price:{fontSize:14,fontWeight:'bold',color:'#d87516',textAlign:'right',marginTop:5},
  addButton:{backgroundColor:'#183957',paddingHorizontal:14,paddingVertical:10,borderRadius:10},
  addText:{color:'#fff',fontWeight:'bold'},
  cartItem:{backgroundColor:'#fff',padding:14,borderRadius:14,marginBottom:10,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  quantity:{flexDirection:'row',alignItems:'center',gap:14},
  qtyButton:{fontSize:22,color:'#d87516',fontWeight:'bold'},
  qtyText:{fontWeight:'bold',color:'#26384d'},
  label:{fontSize:13,fontWeight:'bold',color:'#26384d',textAlign:'right',marginTop:15,marginBottom:8},
  totalRow:{backgroundColor:'#fff',padding:15,borderRadius:13,marginTop:14},
  total:{fontSize:17,fontWeight:'bold',color:'#183957',textAlign:'right'},
  notice:{padding:12,backgroundColor:'#fff5e8',borderRadius:12,marginTop:12},
  noticeText:{fontSize:11,color:'#8a5b24',textAlign:'center',lineHeight:18},
  orderCard:{backgroundColor:'#fff',padding:15,borderRadius:15,marginBottom:11},
  trackingMap:{height:190,marginTop:10,borderRadius:13,overflow:'hidden'},
  status:{color:'#32845b',fontWeight:'bold',textAlign:'right',marginTop:8},
  secondary:{backgroundColor:'#183957',padding:14,borderRadius:12,alignItems:'center',marginTop:15},
  secondaryText:{color:'#fff',fontWeight:'bold'},
  nav:{height:64,backgroundColor:'#fff',borderTopWidth:1,borderColor:'#e9edf1',flexDirection:'row',justifyContent:'space-around',alignItems:'center'},
  navActive:{color:'#e47c19',fontSize:11,textAlign:'center',fontWeight:'bold'},
  navItem:{color:'#87909a',fontSize:11,textAlign:'center'}
});
