Pod::Spec.new do |s|
  s.name           = 'ExpoBleAttendance'
  s.version        = '1.0.0'
  s.summary        = 'Bluetooth Low Energy attendance beacon module'
  s.description    = 'Native BLE scanning and advertising for GPS Attendance.'
  s.license        = { :type => 'UNLICENSED' }
  s.author         = 'gps-attendance'
  s.homepage       = 'https://github.com/xuanmanhneee/gps-attendance'
  s.platforms      = { :ios => '15.1' }
  s.source         = { :path => '.' }
  s.source_files   = '*.swift'
  s.dependency 'ExpoModulesCore'
end
