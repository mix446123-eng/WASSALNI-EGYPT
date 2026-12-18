import React, { useState } from 'react';
import { SafeAreaView, View, Text, ScrollView, Pressable, StyleSheet, StatusBar, ActivityIndicator, Alert } from 'react-native';
import * as Location from 'expo-location';
import PlacesMap from './src/components/PlacesMap';
import { findNearbyPlaces } from './src/services/places';
import { isBackendConfigured } from './src/lib/supabase';

const categories = ['🍔 مطاعم', '🛒 سوبر ماركت', '💊 صيدليات', '☕ كافيهات'];
export default function App() {
  const [position, setPosition] = useState(null);
  const [places, setPlaces] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);

  async function loadNearbyPlaces() {
    setLoading(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') throw new Error('اسمح للتطبيق بالوصول إلى موقعك لعرض الأماكن القريبة.');
      const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const coords = { latitude: current.coords.latitude, longitude: current.coords.longitude };
      setPosition(coords);
      const results = await findNearbyPlaces(coords.latitude, coords.longitude);
      setPlaces(results);
      setLoaded(true);
    } catch (error) {
      Alert.alert('تعذر تحميل الأماكن', error.message || 'حاول مرة أخرى بعد قليل.');
    } finally {
      setLoading(false);
    }
  }

  return <SafeAreaView style={s.safe}>
    <StatusBar barStyle="dark-content" backgroundColor="#fff" />
    <ScrollView contentContainerStyle={s.page}>
      <View style={s.header}>
        <View><Text style={s.brand}>وصلني <Text style={s.brand2}>مصر</Text></Text><Text style={s.sub}>كل اللي تحتاجه.. لحد عندك</Text></View>
        <Text style={s.pin}>📍 حسب موقعك</Text>
      </View>
      <View style={s.hero}><Text style={s.heroTitle}>طلبك يوصلك لحد باب البيت</Text><Text style={s.heroText}>اكتشف المطاعم والمحلات القريبة منك على الخريطة</Text><Text style={s.heroEmoji}>🛵</Text></View>
      <Text style={s.heading}>الأقسام</Text>
      <View style={s.categories}>{categories.map(x=><View key={x} style={s.category}><Text style={s.catText}>{x}</Text></View>)}</View>
      <View style={s.row}><Text style={s.heading}>الأماكن القريبة منك</Text><Text style={s.source}>بيانات خريطة حقيقية</Text></View>
      <Pressable style={s.loadButton} onPress={loadNearbyPlaces} disabled={loading}>
        {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.loadText}>{loaded ? 'تحديث الأماكن القريبة' : 'اعرض المطاعم والمحلات على الخريطة'}</Text>}
      </Pressable>
      {position && <View style={s.map}><PlacesMap latitude={position.latitude} longitude={position.longitude} places={places} /></View>}
      {loaded && <Text style={s.count}>تم العثور على {places.length} مكانًا مسجلًا على OpenStreetMap بالقرب منك.</Text>}
      {places.map(place=><View key={place.id} style={s.shop}>
        <View style={s.shopIcon}><Text style={{fontSize:27}}>{place.category === 'restaurant' ? '🍽️' : place.category === 'fast_food' ? '🍔' : place.category === 'cafe' ? '☕' : place.category === 'pharmacy' ? '💊' : '🛒'}</Text></View>
        <View style={{flex:1}}><Text style={s.shopName}>{place.name}</Text><Text style={s.shopDesc}>{place.address || 'مكان مسجل على الخريطة'} · {place.source}</Text></View>
      </View>)}
      {!loaded && <View style={s.notice}><Text style={s.noticeText}>اضغط الزر للسماح بتحديد موقعك وعرض الأماكن المسجلة فعليًا بالقرب منك.</Text></View>}
      <View style={s.notice}><Text style={s.noticeText}>الأماكن المعروضة من OpenStreetMap وليست بالضرورة متعاقدة مع وصلني مصر. نظام الطلبات والحسابات يحتاج ربط قاعدة بيانات Supabase قبل التشغيل التجاري.</Text></View>
      {!isBackendConfigured && <Text style={s.backend}>قاعدة بيانات الحسابات والطلبات لم تُربط بعد.</Text>}
    </ScrollView>
    <View style={s.nav}><Text style={s.navActive}>⌂\nالرئيسية</Text><Text style={s.navItem}>♡\nالمفضلة</Text><Text style={s.navItem}>🛒\nالسلة</Text><Text style={s.navItem}>♙\nحسابي</Text></View>
  </SafeAreaView>;
}
const s=StyleSheet.create({
 safe:{flex:1,backgroundColor:'#f6f7f9'},page:{padding:18,paddingBottom:28},
 header:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginBottom:20},
 brand:{fontSize:28,fontWeight:'900',color:'#142b49'},brand2:{color:'#ef8a24'},sub:{fontSize:12,color:'#77808c',marginTop:3},
 pin:{backgroundColor:'#fff',padding:10,borderRadius:12,color:'#26384d',fontSize:11},
 hero:{backgroundColor:'#183957',borderRadius:20,padding:20,minHeight:140,marginBottom:22,overflow:'hidden'},
 heroTitle:{fontSize:20,fontWeight:'bold',color:'#fff',textAlign:'right'},heroText:{fontSize:13,color:'#dce7ef',textAlign:'right',marginTop:8},heroEmoji:{position:'absolute',left:18,bottom:8,fontSize:48},
 heading:{fontSize:18,fontWeight:'bold',color:'#1c2d40',textAlign:'right',marginBottom:12},
 categories:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',marginBottom:22},
 category:{width:'48%',backgroundColor:'#fff',padding:15,borderRadius:14,marginBottom:10,alignItems:'center'},catText:{fontWeight:'700',color:'#26384d'},
 row:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},source:{color:'#32845b',fontSize:10,marginBottom:12},
 loadButton:{backgroundColor:'#e47c19',borderRadius:13,padding:15,alignItems:'center',marginBottom:12},loadText:{color:'#fff',fontWeight:'bold'},
 map:{height:290,borderRadius:16,overflow:'hidden',marginBottom:12},count:{textAlign:'right',color:'#32845b',fontSize:12,marginBottom:10},
 shop:{backgroundColor:'#fff',padding:13,borderRadius:15,marginBottom:10,flexDirection:'row',alignItems:'center',gap:12},
 shopIcon:{width:54,height:54,borderRadius:14,backgroundColor:'#fff3e6',alignItems:'center',justifyContent:'center'},
 shopName:{fontSize:15,fontWeight:'bold',color:'#1c2d40',textAlign:'right'},shopDesc:{fontSize:10,color:'#7b8490',textAlign:'right',marginTop:4},
 notice:{padding:12,backgroundColor:'#fff5e8',borderRadius:12,marginTop:8},noticeText:{fontSize:11,color:'#8a5b24',textAlign:'center',lineHeight:18},
 backend:{fontSize:11,color:'#9b4d28',textAlign:'center',marginTop:10},
 nav:{height:62,backgroundColor:'#fff',borderTopWidth:1,borderColor:'#e9edf1',flexDirection:'row',justifyContent:'space-around',alignItems:'center'},
 navActive:{color:'#e47c19',fontSize:11,textAlign:'center',fontWeight:'bold'},navItem:{color:'#87909a',fontSize:11,textAlign:'center'}
});