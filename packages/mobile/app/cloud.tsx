import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { CloudAccount } from '../components/cloud/CloudAccount';
import { NavBar } from '../components/ui/nav-bar';

export default function CloudScreen() {
  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar back title="Mainframe Cloud" testID="cloud-nav" onBackPress={() => router.back()} />
      <ScrollView contentContainerStyle={{ paddingTop: 16, paddingBottom: 44 }}>
        <CloudAccount />
      </ScrollView>
    </View>
  );
}
