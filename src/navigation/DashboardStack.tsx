import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { useDeskAuth } from '../context/DeskAuthContext';
import { useLearnerAccess } from '../context/LearnerAccessContext';
import { activeModules, screenAllowed } from '../lib/schoolModules';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { DashboardHomeScreen } from '../screens/dashboard/DashboardHomeScreen';
import { NotificationsScreen } from '../screens/dashboard/NotificationsScreen';
import { DeskModuleWebScreen } from '../screens/dashboard/DeskModuleWebScreen';
import { FeaturePlaceholderScreen } from '../screens/dashboard/FeaturePlaceholderScreen';
import { SchoolInfoScreen } from '../screens/dashboard/SchoolInfoScreen';
import { DisciplineScreen } from '../screens/dashboard/DisciplineScreen';
import { DisciplineDetailScreen } from '../screens/dashboard/DisciplineDetailScreen';
import { DisciplineStudentScreen } from '../screens/dashboard/DisciplineStudentScreen';
import { EditDisciplineIncidentScreen } from '../screens/dashboard/EditDisciplineIncidentScreen';
import { EventsScreen } from '../screens/dashboard/EventsScreen';
import { MeetingsScreen } from '../screens/dashboard/MeetingsScreen';
import { MeetingRoomScreen } from '../screens/dashboard/MeetingRoomScreen';
import { AssessmentsScreen } from '../screens/dashboard/AssessmentsScreen';
import { ParentReportFormScreen } from '../screens/dashboard/ParentReportFormScreen';
import { ParentClassAnalysisScreen } from '../screens/dashboard/ParentClassAnalysisScreen';
import { TeachersScreen } from '../screens/dashboard/TeachersScreen';
import { LibraryScreen } from '../screens/dashboard/LibraryScreen';
import { ClubsScreen } from '../screens/dashboard/ClubsScreen';
import { AccountsScreen } from '../screens/dashboard/AccountsScreen';
import { SchoolPaymentsPendingScreen } from '../screens/dashboard/SchoolPaymentsPendingScreen';
import { ReceiptViewScreen } from '../screens/dashboard/ReceiptViewScreen';
import { TransportScreen } from '../screens/dashboard/TransportScreen';
import { AttendanceScreen } from '../screens/dashboard/AttendanceScreen';
import { BursaryScreen } from '../screens/dashboard/BursaryScreen';
import { ReferralScreen } from '../screens/dashboard/ReferralScreen';
import { SecurityHomeScreen } from '../screens/dashboard/SecurityHomeScreen';
import { FleetMapScreen } from '../screens/dashboard/FleetMapScreen';
import { JoinSchoolScreen } from '../screens/dashboard/JoinSchoolScreen';
import { EnterMarksScreen } from '../screens/dashboard/EnterMarksScreen';
import { TeacherMarksheetScreen } from '../screens/dashboard/TeacherMarksheetScreen';
import { EnterMarksEntryScreen } from '../screens/dashboard/EnterMarksEntryScreen';
import { TeacherClassesScreen } from '../screens/dashboard/TeacherClassesScreen';
import { TeacherReportsScreen } from '../screens/dashboard/TeacherReportsScreen';
import { StudentGradesScreen } from '../screens/dashboard/StudentGradesScreen';
import { StudentExamDetailScreen } from '../screens/dashboard/StudentExamDetailScreen';
import { StudentAssignmentsScreen } from '../screens/dashboard/StudentAssignmentsScreen';
import { StudentAttendanceScreen } from '../screens/dashboard/StudentAttendanceScreen';
import { StudentPocketMoneyScreen } from '../screens/dashboard/StudentPocketMoneyScreen';
import { ApprovalsScreen } from '../screens/dashboard/ApprovalsScreen';
import { AdminStudentsScreen } from '../screens/dashboard/AdminStudentsScreen';
import { AdmitStudentScreen } from '../screens/dashboard/AdmitStudentScreen';
import { AdminTeachersScreen } from '../screens/dashboard/AdminTeachersScreen';
import { AdminParentsScreen } from '../screens/dashboard/AdminParentsScreen';
import { SchoolOverviewScreen } from '../screens/dashboard/SchoolOverviewScreen';
import { AdminAccountsScreen } from '../screens/dashboard/AdminAccountsScreen';
import { SuperAdminHubScreen } from '../screens/dashboard/SuperAdminHubScreen';
import { SuperAdminSchoolsScreen } from '../screens/dashboard/SuperAdminSchoolsScreen';
import { TeacherTimetableScreen } from '../screens/dashboard/TeacherTimetableScreen';
import { RecordDisciplineScreen } from '../screens/dashboard/RecordDisciplineScreen';
import { TeacherProgressScreen } from '../screens/dashboard/TeacherProgressScreen';
import { ClassRegisterScreen } from '../screens/dashboard/ClassRegisterScreen';
import { TukuPayInfoScreen } from '../screens/dashboard/TukuPayInfoScreen';
import { BulkSmsScreen } from '../screens/dashboard/BulkSmsScreen';
import { DashboardStackParamList } from './types';
import LeaveSchoolScreen from '../screens/profile/LeaveSchoolScreen';
import ConnectedAssistantsScreen from '../screens/profile/ConnectedAssistantsScreen';
import { useAppTheme } from '../context/AppThemeContext';
import { AppTopBar } from '../components/navigation/AppTopBar';

const Stack = createNativeStackNavigator<DashboardStackParamList>();

/** Camera / ML Kit screens — load on demand so cold start does not pull expo-camera. */
const lazyCamera = {
  SecurityFaceEnroll: () =>
    require('../screens/dashboard/SecurityFaceEnrollScreen').SecurityFaceEnrollScreen,
  SecurityDailyAttendance: () =>
    require('../screens/dashboard/SecurityDailyAttendanceScreen').SecurityDailyAttendanceScreen,
  FaceSelfEnroll: () =>
    require('../screens/dashboard/FaceSelfEnrollScreen').FaceSelfEnrollScreen,
  GateQr: () => require('../screens/dashboard/GateQrScreen').GateQrScreen,
  GateCheckIn: () => require('../screens/dashboard/GateCheckInScreen').GateCheckInScreen,
  ScanMarksheet: () => require('../screens/dashboard/ScanMarksheetScreen').ScanMarksheetScreen,
};

export function DashboardStack() {
  const { palette } = useAppTheme();
  const {selectedSchool,schools}=useDeskAuth();
  const {audience,visibility}=useLearnerAccess();
  const modules=activeModules(selectedSchool,schools);
  return (
    <Stack.Navigator
      screenLayout={({route,children,navigation})=>{
        const path=(route.params as {deskPath?:string}|undefined)?.deskPath;
        if(screenAllowed(route.name,modules,audience?visibility[audience]:{},path)) return children;
        return <View style={{flex:1,justifyContent:'center',alignItems:'center',padding:24,gap:16}}>
          <Text style={{fontSize:17,textAlign:'center',color:palette.primary}}>This feature is off at {selectedSchool?.name || 'this school'}.</Text>
          <Pressable accessibilityRole="button" onPress={()=>navigation.navigate('DashboardHome')} style={{backgroundColor:palette.primary,padding:14,borderRadius:12}}>
            <Text style={{color:palette.primaryForeground,fontWeight:'600'}}>Back to dashboard</Text>
          </Pressable>
        </View>
      }}
      screenOptions={{
        // Module screens draw their own back bar under the floating app header (headerShown: false). A screen
        // that shows a header gets the app's top bar (same green, pattern and curve), taking its own height.
        header: ({ navigation, route, options, back }) => (
          <AppTopBar
            variant="stack"
            underAppHeader
            title={typeof options.title === 'string' ? options.title : route.name}
            onBack={back ? () => navigation.goBack() : undefined}
            pageColor={palette.muted}
          />
        ),
        contentStyle: { backgroundColor: palette.muted },
      }}>
      <Stack.Screen
        name="DashboardHome"
        component={DashboardHomeScreen}
        options={{ title: 'Dashboard', headerShown: false }}
      />
      <Stack.Screen
        name="Notifications"
        component={NotificationsScreen}
        options={{ title: 'Notifications', headerShown: false }}
      />
      <Stack.Screen
        name="DeskModule"
        component={DeskModuleWebScreen}
        options={({ route }) => ({ title: route.params.title, headerShown: false })}
      />
      <Stack.Screen
        name="SchoolInfo"
        component={SchoolInfoScreen}
        options={{ title: 'School information', headerShown: false }}
      />
      <Stack.Screen
        name="Discipline"
        component={DisciplineScreen}
        options={{ title: 'Discipline', headerShown: false }}
      />
      <Stack.Screen
        name="DisciplineDetail"
        component={DisciplineDetailScreen}
        options={{ title: 'Discipline case', headerShown: false }}
      />
      <Stack.Screen
        name="DisciplineStudent"
        component={DisciplineStudentScreen}
        options={{ title: 'Learner conduct', headerShown: false }}
      />
      <Stack.Screen
        name="EditDisciplineIncident"
        component={EditDisciplineIncidentScreen}
        options={{ title: 'Edit case', headerShown: false }}
      />
      <Stack.Screen
        name="Events"
        component={EventsScreen}
        options={{ title: 'Events', headerShown: false }}
      />
      <Stack.Screen
        name="Meetings"
        component={MeetingsScreen}
        options={{ title: 'Meetings', headerShown: false }}
      />
      <Stack.Screen
        name="MeetingRoom"
        component={MeetingRoomScreen}
        options={{ title: 'Tukua Meet', headerShown: false }}
      />
      <Stack.Screen
        name="Assessments"
        component={AssessmentsScreen}
        options={{ title: 'Assessments', headerShown: false }}
      />
      <Stack.Screen
        name="ParentReportForm"
        component={ParentReportFormScreen}
        options={{ title: 'Report form', headerShown: false }}
      />
      <Stack.Screen
        name="ParentClassAnalysis"
        component={ParentClassAnalysisScreen}
        options={{ title: 'Class analysis', headerShown: false }}
      />
      <Stack.Screen
        name="Teachers"
        component={TeachersScreen}
        options={{ title: 'Teachers', headerShown: false }}
      />
      <Stack.Screen
        name="Library"
        component={LibraryScreen}
        options={{ title: 'Library', headerShown: false }}
      />
      <Stack.Screen
        name="Clubs"
        component={ClubsScreen}
        options={{ title: 'Clubs', headerShown: false }}
      />
      <Stack.Screen
        name="Accounts"
        component={AccountsScreen}
        options={{ title: 'Accounts', headerShown: false }}
      />
      <Stack.Screen
        name="SchoolPaymentsPending"
        component={SchoolPaymentsPendingScreen}
        options={{ title: 'Pay fees', headerShown: false }}
      />
      <Stack.Screen
        name="ReceiptView"
        component={ReceiptViewScreen}
        options={{ title: 'Receipt', headerShown: false }}
      />
      <Stack.Screen
        name="Transport"
        component={TransportScreen}
        options={{ title: 'Transport', headerShown: false }}
      />
      <Stack.Screen
        name="Attendance"
        component={AttendanceScreen}
        options={{ title: 'Attendance', headerShown: false }}
      />
      <Stack.Screen
        name="Bursary"
        component={BursaryScreen}
        options={{ title: 'Bursary', headerShown: false }}
      />
      <Stack.Screen
        name="Referral"
        component={ReferralScreen}
        options={{ title: 'Refer & Earn', headerShown: false }}
      />
      <Stack.Screen
        name="SecurityHome"
        component={SecurityHomeScreen}
        options={{ title: 'Security', headerShown: false }}
      />
      <Stack.Screen name="FleetMap" component={FleetMapScreen} options={{ title: 'Fleet map', headerShown: false }} />
      <Stack.Screen
        name="SecurityFaceEnroll"
        getComponent={lazyCamera.SecurityFaceEnroll}
        options={{ title: 'Face enroll', headerShown: false }}
      />
      <Stack.Screen
        name="SecurityDailyAttendance"
        getComponent={lazyCamera.SecurityDailyAttendance}
        options={{ title: 'Daily attendance', headerShown: false }}
      />
      <Stack.Screen
        name="FaceSelfEnroll"
        getComponent={lazyCamera.FaceSelfEnroll}
        options={{ title: 'My face', headerShown: false }}
      />
      <Stack.Screen
        name="GateQr"
        getComponent={lazyCamera.GateQr}
        options={{ title: 'Gate QR', headerShown: false }}
      />
      <Stack.Screen
        name="GateCheckIn"
        getComponent={lazyCamera.GateCheckIn}
        options={{ title: 'Gate check-in', headerShown: false }}
      />
      <Stack.Screen
        name="JoinSchool"
        component={JoinSchoolScreen}
        options={{ title: 'Join school', headerShown: false }}
      />
      <Stack.Screen name="LeaveSchool" component={LeaveSchoolScreen} options={{ title: 'Leave school' }} />
      <Stack.Screen name="ConnectedAssistants" component={ConnectedAssistantsScreen} options={{ title: 'Connected AI assistants' }} />
      <Stack.Screen
        name="EnterMarks"
        component={EnterMarksScreen}
        options={{ title: 'Enter marks', headerShown: false }}
      />
      <Stack.Screen
        name="TeacherMarksheet"
        component={TeacherMarksheetScreen}
        options={{ title: 'Marksheet', headerShown: false }}
      />
      <Stack.Screen
        name="EnterMarksEntry"
        component={EnterMarksEntryScreen}
        options={({ route }) => ({ title: route.params.title, headerShown: false })}
      />
      <Stack.Screen
        name="ScanMarksheet"
        getComponent={lazyCamera.ScanMarksheet}
        options={{ title: 'Scan marksheet', headerShown: false }}
      />
      <Stack.Screen
        name="TeacherClasses"
        component={TeacherClassesScreen}
        options={{ title: 'My classes', headerShown: false }}
      />
      <Stack.Screen
        name="TeacherReports"
        component={TeacherReportsScreen}
        options={{ title: 'Reports', headerShown: false }}
      />
      <Stack.Screen
        name="StudentGrades"
        component={StudentGradesScreen}
        options={{ title: 'My grades', headerShown: false }}
      />
      <Stack.Screen
        name="StudentExamDetail"
        component={StudentExamDetailScreen}
        options={{ title: 'Exam detail', headerShown: false }}
      />
      <Stack.Screen
        name="StudentAssignments"
        component={StudentAssignmentsScreen}
        options={{ title: 'Assignments', headerShown: false }}
      />
      <Stack.Screen
        name="StudentAttendance"
        component={StudentAttendanceScreen}
        options={{ title: 'Attendance', headerShown: false }}
      />
      <Stack.Screen
        name="StudentPocketMoney"
        component={StudentPocketMoneyScreen}
        options={{ title: 'Pocket money', headerShown: false }}
      />
      <Stack.Screen
        name="Approvals"
        component={ApprovalsScreen}
        options={{ title: 'Approvals', headerShown: false }}
      />
      <Stack.Screen
        name="AdminStudents"
        component={AdminStudentsScreen}
        options={{ title: 'Students', headerShown: false }}
      />
      <Stack.Screen
        name="AdmitStudent"
        component={AdmitStudentScreen}
        options={{ title: 'Admit student', headerShown: false }}
      />
      <Stack.Screen
        name="AdminTeachers"
        component={AdminTeachersScreen}
        options={{ title: 'Teachers', headerShown: false }}
      />
      <Stack.Screen
        name="AdminParents"
        component={AdminParentsScreen}
        options={{ title: 'Parents', headerShown: false }}
      />
      <Stack.Screen
        name="SchoolOverview"
        component={SchoolOverviewScreen}
        options={{ title: 'School overview', headerShown: false }}
      />
      <Stack.Screen
        name="AdminAccounts"
        component={AdminAccountsScreen}
        options={{ title: 'Accounts', headerShown: false }}
      />
      <Stack.Screen
        name="SuperAdminHub"
        component={SuperAdminHubScreen}
        options={{ title: 'Platform hub', headerShown: false }}
      />
      <Stack.Screen
        name="SuperAdminSchools"
        component={SuperAdminSchoolsScreen}
        options={{ title: 'Schools', headerShown: false }}
      />
      {/* TukuPay wallet screens (screens/pay) are off the navigation for now (owner, 2026-12-05): the dashboard offers
          "TukuPay" (TukuPayInfo: what it is + Download) instead. */}
      <Stack.Screen
        name="TeacherTimetable"
        component={TeacherTimetableScreen}
        options={{ title: 'My timetable', headerShown: false }}
      />
      <Stack.Screen
        name="BulkSms"
        component={BulkSmsScreen}
        options={{ title: 'Bulk SMS', headerShown: false }}
      />
      <Stack.Screen
        name="TukuPayInfo"
        component={TukuPayInfoScreen}
        options={{ title: 'TukuPay', headerShown: false }}
      />
      <Stack.Screen
        name="ClassRegister"
        component={ClassRegisterScreen}
        options={{ title: 'Class register', headerShown: false }}
      />
      <Stack.Screen
        name="RecordDiscipline"
        component={RecordDisciplineScreen}
        options={{ title: 'Record case', headerShown: false }}
      />
      <Stack.Screen
        name="TeacherProgress"
        component={TeacherProgressScreen}
        options={{ title: 'Progress', headerShown: false }}
      />
      <Stack.Screen
        name="FeaturePlaceholder"
        component={FeaturePlaceholderScreen}
        options={({ route }) => ({ title: route.params.title, headerShown: false })}
      />
    </Stack.Navigator>
  );
}
